package com.example.v2raylitetest.vpn

import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.net.TrafficStats
import android.util.Log
import com.example.v2raylitetest.AppLog
import com.example.v2raylitetest.AppLogStore
import com.example.v2raylitetest.ConfigRepository
import com.example.v2raylitetest.ProfileRepository
import com.example.v2raylitetest.V2rayCallback
import com.example.v2raylitetest.ZNetVpnService
import com.example.v2raylitetest.settings.SettingsStore
import libv2ray.CoreController
import libv2ray.Libv2ray
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.ServerSocket
import java.net.URL
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max

class VpnFacade(
    private val appContext: Context,
    private val host: Host,
    private val onStatus: (JSONObject) -> Unit,
) {

    interface Host {
        fun startVpnForegroundService(configText: String?, remark: String, xraySha: String)
        fun requestVpnStopService()
    }

    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val actionInFlight = AtomicBoolean(false)

    private var core: CoreController? = null
    private var coreInitAttempted = false

    private val configRepository = ConfigRepository(appContext)
    private val profileRepository = ProfileRepository(appContext)
    private val settingsStore = SettingsStore(appContext)
    private val subscriptionPrefs = appContext.getSharedPreferences("subscription_meta", Context.MODE_PRIVATE)

    private val coreBaseDir = File(appContext.filesDir, "v2ray").apply { mkdirs() }
    private val coreTmpDir = File(appContext.cacheDir, "v2ray-tmp").apply { mkdirs() }

    private val selectedProfilePrefs = appContext.getSharedPreferences("web_ui", Context.MODE_PRIVATE)
    private val profiles = mutableListOf<ProfileRepository.Profile>()

    @Volatile private var selectedProfileId: String? = null
    @Volatile private var pendingHevYaml: String? = null
    @Volatile private var currentRemark: String = "-"
    @Volatile private var currentXraySha: String = "-"
    @Volatile private var lastTrafficRxBytes: Long = TrafficStats.getTotalRxBytes().coerceAtLeast(0L)
    @Volatile private var lastTrafficTxBytes: Long = TrafficStats.getTotalTxBytes().coerceAtLeast(0L)
    @Volatile private var lastTrafficTsMs: Long = SystemClock.elapsedRealtime()
    @Volatile private var lastPingMs: Long = -1L
    @Volatile private var lastPingProbeTsMs: Long = 0L
    @Volatile private var lastPingSuccessTsMs: Long = 0L

    init {
        configRepository.ensureDefault()
        loadProfiles()
    }

    fun release(stopVpn: Boolean = false) {
        if (stopVpn) {
            runInWorker { stopPipeline("facade_release") }
        }
        executor.shutdownNow()
    }

    fun getSettingsJson(): JSONObject = settingsStore.toJson()

    fun setSettings(json: JSONObject): JSONObject {
        return settingsStore.toJson(settingsStore.update(json))
    }

    fun getInstalledAppsJson(): JSONArray {
        val pm = appContext.packageManager
        val seen = linkedSetOf<String>()
        val items = mutableListOf<JSONObject>()
        fun addItem(pkg: String, label: String, isSystem: Boolean) {
            val normalizedPkg = pkg.trim()
            if (normalizedPkg.isBlank() || normalizedPkg == appContext.packageName || !seen.add(normalizedPkg)) return
            items += JSONObject()
                .put("id", normalizedPkg)
                .put("packageName", normalizedPkg)
                .put("title", label.ifBlank { normalizedPkg })
                .put("name", label.ifBlank { normalizedPkg })
                .put("system", isSystem)
        }

        val installedApps: List<android.content.pm.ApplicationInfo> = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getInstalledApplications(
                    android.content.pm.PackageManager.ApplicationInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                pm.getInstalledApplications(0)
            }
        }.getOrDefault(emptyList())
        installedApps.forEach { ai ->
            val pkg = ai.packageName?.trim().orEmpty()
            val label: String = runCatching { pm.getApplicationLabel(ai).toString() }.getOrDefault(pkg)
            val isSystem = (ai.flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0
                || (ai.flags and android.content.pm.ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
            addItem(pkg, label, isSystem)
        }

        // Merge launcher activities as an additional source (helps on devices with package visibility quirks).
        val launchIntent = android.content.Intent(android.content.Intent.ACTION_MAIN).apply {
            addCategory(android.content.Intent.CATEGORY_LAUNCHER)
        }
        val resolved: List<android.content.pm.ResolveInfo> = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(
                    launchIntent,
                    android.content.pm.PackageManager.ResolveInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(launchIntent, 0)
            }
        }.getOrDefault(emptyList())
        resolved.forEach { ri ->
            val pkg = ri.activityInfo?.packageName?.trim().orEmpty()
            val label: String = runCatching { ri.loadLabel(pm).toString() }.getOrDefault(pkg)
            val ai = runCatching { pm.getApplicationInfo(pkg, 0) }.getOrNull()
            val isSystem = ai?.let {
                (it.flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0
                    || (it.flags and android.content.pm.ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
            } ?: false
            addItem(pkg, label, isSystem)
        }

        // Put user apps first, then system apps; inside groups sort by title.
        items.sortWith(
            compareBy<JSONObject>(
                { it.optBoolean("system", false) },
                { it.optString("title").lowercase() }
            )
        )
        return JSONArray().apply { items.forEach { put(it) } }
    }

    fun getProfileJson(): JSONObject {
        val profileTitle = subscriptionPrefs.getString(KEY_META_PROFILE_TITLE, "").orEmpty().trim()
        val statusFromMeta = subscriptionPrefs.getString(KEY_META_STATUS, "").orEmpty().trim()
        val profile = selectedProfile()
        return JSONObject().apply {
            put("login", profileTitle.ifBlank { profile?.name ?: "user" })
            put("email", "")
            // Subscription status must not depend on current VPN connection state.
            put("status", statusFromMeta.ifBlank { "inactive" })
            put("expiresAt", "")
        }
    }

    fun getServersJson(): JSONArray {
        return JSONArray().apply {
            profiles.forEach { p ->
                put(
                    JSONObject().apply {
                        put("id", p.id)
                        put("title", p.name)
                    }
                )
            }
        }
    }

    fun getServersForSubscriptionBridgeJson(): JSONArray {
        return JSONArray().apply {
            profiles.forEach { p ->
                val url = p.raw.trim()
                if (!url.startsWith("vless://", ignoreCase = true)) return@forEach
                put(
                    JSONObject()
                        .put("url", url)
                        .put("name", p.name)
                )
            }
        }
    }

    fun setServer(serverId: String): JSONObject {
        val key = serverId.trim()
        val found = profiles.firstOrNull { it.id == key || it.raw == key }
        if (found != null) {
            selectedProfileId = found.id
            selectedProfilePrefs.edit().putString(KEY_SELECTED_PROFILE_ID, found.id).apply()
            return JSONObject().put("selected", found.id)
        }
        return JSONObject().put("selected", JSONObject.NULL)
    }

    fun addSubscriptionUrl(url: String): JSONObject {
        runInWorker {
            importFromSubscriptionUrl(url)
            loadProfiles()
        }
        return JSONObject().put("queued", true)
    }

    fun importSubscription(url: String): JSONObject = addSubscriptionUrl(url)

    fun importSubscriptionSync(url: String): JSONObject {
        val source = url.trim()
        if (source.isBlank()) {
            return JSONObject().put("ok", false).put("error", "subscription url is blank")
        }
        importFromSubscriptionUrl(source)
        loadProfiles()
        return JSONObject().put("ok", true).put("source", source).put("count", profiles.size)
    }

    fun importSubscriptionTextSync(text: String, source: String): JSONObject {
        val normalizedSource = source.trim().ifBlank { "subscription:inline" }
        importFromSubscriptionText(text, normalizedSource)
        loadProfiles()
        return JSONObject().put("ok", true).put("source", normalizedSource).put("count", profiles.size)
    }

    fun getSubscriptionMetaJson(): JSONObject {
        return JSONObject()
            .put("profileTitle", subscriptionPrefs.getString(KEY_META_PROFILE_TITLE, "").orEmpty())
            .put("status", subscriptionPrefs.getString(KEY_META_STATUS, "").orEmpty())
            .put("supportUrl", subscriptionPrefs.getString(KEY_META_SUPPORT_URL, "").orEmpty())
            .put("announce", subscriptionPrefs.getString(KEY_META_ANNOUNCE, "").orEmpty())
            .put("announceUrl", subscriptionPrefs.getString(KEY_META_ANNOUNCE_URL, "").orEmpty())
            .put("profileWebPageUrl", subscriptionPrefs.getString(KEY_META_PROFILE_WEB_PAGE_URL, "").orEmpty())
            .put("subscriptionUrl", subscriptionPrefs.getString(KEY_META_SUBSCRIPTION_URL, "").orEmpty())
            .put("lastSyncTs", subscriptionPrefs.getLong(KEY_META_LAST_SYNC_TS, 0L))
    }

    fun getCurrentSubscriptionUrl(): String {
        return subscriptionPrefs.getString(KEY_META_SUBSCRIPTION_URL, "").orEmpty().trim()
    }

    fun refreshSubscriptionIfDue(periodMs: Long = ONE_HOUR_MS): JSONObject {
        val url = getCurrentSubscriptionUrl()
        if (url.isBlank()) return JSONObject().put("ok", false).put("reason", "empty_url")
        val lastSyncTs = subscriptionPrefs.getLong(KEY_META_LAST_SYNC_TS, 0L)
        val now = System.currentTimeMillis()
        if (now - lastSyncTs < periodMs) {
            return JSONObject().put("ok", true).put("skipped", true).put("reason", "not_due")
        }
        return importSubscriptionSync(url).put("refreshed", true)
    }

    fun getVpnStatusJson(): JSONObject {
        val raw = ZNetVpnService.currentStateForUi.uppercase()
        val state = when (raw) {
            "RUNNING" -> "connected"
            "STARTING", "STOPPING" -> "connecting"
            "ERROR" -> "error"
            else -> "disconnected"
        }
        return JSONObject().apply {
            put("state", state)
            put("connected", state == "connected")
            put("lastError", if (state == "error") "pipeline_error" else JSONObject.NULL)
        }
    }

    fun getServiceLogsJson(limitLines: Int = 300): JSONObject {
        val raw = AppLogStore.snapshot()
        val trimmed = raw.lineSequence()
            .toList()
            .takeLast(limitLines.coerceIn(50, 2000))
            .joinToString(separator = "\n")
        return JSONObject()
            .put("logs", trimmed)
            .put("lines", trimmed.lineSequence().count())
    }

    fun getTrafficStatsJson(): JSONObject {
        if (!isVpnRunningLike()) {
            lastTrafficRxBytes = TrafficStats.getTotalRxBytes().coerceAtLeast(0L)
            lastTrafficTxBytes = TrafficStats.getTotalTxBytes().coerceAtLeast(0L)
            lastTrafficTsMs = SystemClock.elapsedRealtime()
            lastPingMs = -1L
            lastPingSuccessTsMs = 0L
            return JSONObject()
                .put("downloadBps", 0)
                .put("uploadBps", 0)
                .put("downloadMbps", 0.0)
                .put("uploadMbps", 0.0)
                .put("pingMs", JSONObject.NULL)
        }
        val nowMs = SystemClock.elapsedRealtime()
        val rxNow = TrafficStats.getTotalRxBytes().coerceAtLeast(0L)
        val txNow = TrafficStats.getTotalTxBytes().coerceAtLeast(0L)

        val dtMs = max(1L, nowMs - lastTrafficTsMs)
        val dRx = max(0L, rxNow - lastTrafficRxBytes)
        val dTx = max(0L, txNow - lastTrafficTxBytes)

        val rxBytesPerSec = (dRx * 1000L) / dtMs
        val txBytesPerSec = (dTx * 1000L) / dtMs

        lastTrafficRxBytes = rxNow
        lastTrafficTxBytes = txNow
        lastTrafficTsMs = nowMs

        if (nowMs - lastPingProbeTsMs >= 5000L) {
            val probedPing = probePingMs()
            if (probedPing > 0L) {
                lastPingMs = probedPing
                lastPingSuccessTsMs = nowMs
            } else if (nowMs - lastPingSuccessTsMs > 30_000L) {
                lastPingMs = -1L
            }
            lastPingProbeTsMs = nowMs
        }

        return JSONObject()
            .put("downloadBps", rxBytesPerSec)
            .put("uploadBps", txBytesPerSec)
            .put("downloadMbps", bytesToMbps(rxBytesPerSec))
            .put("uploadMbps", bytesToMbps(txBytesPerSec))
            .put("pingMs", if (lastPingMs >= 0L) lastPingMs else JSONObject.NULL)
    }

    fun startVpn(payload: JSONObject?): JSONObject {
        if (!actionInFlight.compareAndSet(false, true)) {
            return JSONObject().put("queued", false).put("busy", true)
        }
        if (!globalActionInFlight.compareAndSet(false, true)) {
            actionInFlight.set(false)
            return JSONObject().put("queued", false).put("busy", true)
        }
        val payloadConfigText = payload.extractConfigTextOrNull()
        log(
            if (payloadConfigText.isNullOrBlank()) {
                "startVpn: no explicit configText, using selected profile/default"
            } else {
                "startVpn: using explicit configText (len=${payloadConfigText.length}) head=${payloadConfigText.take(96)}"
            }
        )
        if (payload != null) {
            val serverId = payload.optString("serverId")
            if (serverId.isNotBlank()) setServer(serverId)
        }
        runInWorker {
            try {
                if (!isVpnRunningLike()) {
                    startPipeline(payloadConfigText ?: selectedRawConfig())
                }
            } finally {
                actionInFlight.set(false)
                globalActionInFlight.set(false)
                onStatus(getVpnStatusJson())
            }
        }
        return JSONObject().put("queued", true)
    }

    fun stopVpn(): JSONObject {
        runInWorker {
            stopPipeline("api_stop")
            onStatus(getVpnStatusJson())
        }
        return JSONObject().put("queued", true)
    }

    private fun loadProfiles() {
        profiles.clear()
        profiles.addAll(profileRepository.load())
        selectedProfileId = selectedProfilePrefs.getString(KEY_SELECTED_PROFILE_ID, null)
        if (selectedProfileId == null && profiles.isNotEmpty()) {
            selectedProfileId = profiles.first().id
        }
    }

    private fun selectedProfile(): ProfileRepository.Profile? {
        val id = selectedProfileId
        return if (id == null) profiles.firstOrNull() else profiles.firstOrNull { it.id == id } ?: profiles.firstOrNull()
    }

    private fun selectedRawConfig(): String {
        selectedProfile()?.raw?.let { return it }
        val xrayFile = File(appContext.filesDir, "xray_config.json")
        if (xrayFile.exists()) {
            return runCatching { xrayFile.readText(StandardCharsets.UTF_8) }.getOrDefault(defaultConfigJson)
        }
        return defaultConfigJson
    }

    private fun startPipeline(rawInput: String) {
        try {
            stopPipeline("pre_start_cleanup")

            val resolved = resolveConfig(rawInput.trim()) ?: return
            val settings = settingsStore.read()
            val sessionSocksPort = pickAvailableSocksPort(settings.socksPort)
            if (sessionSocksPort != settings.socksPort) {
                log("SOCKS port busy on ${settings.socksPort}, using $sessionSocksPort for this session")
            }
            val finalJson = ensureMuxDisabled(buildXrayJson(resolved.profile, sessionSocksPort, settings))
            val hevYaml = buildHevYaml(resolved.remark, settings, sessionSocksPort)

            val xrayFile = File(appContext.filesDir, "xray_config.json")
            val xrayFp = writeAtomicAndFingerprint(xrayFile, finalJson.toByteArray(StandardCharsets.UTF_8))

            configRepository.writeAtomic(hevYaml)
            pendingHevYaml = hevYaml
            // Notification/UI must reflect the actually started config, not stale selectedProfile().
            currentRemark = resolved.remark.ifBlank { selectedProfile()?.name ?: "-" }
            currentXraySha = xrayFp.sha256

            if (!ensureCoreInitialized()) return
            val localCore = core ?: return
            localCore.startLoop(finalJson, Build.VERSION.SDK_INT)

            if (!waitForSocksPort("127.0.0.1", sessionSocksPort, 500, 20, 250)) {
                stopPipeline("socks_not_up")
                return
            }

            host.startVpnForegroundService(pendingHevYaml, currentRemark, currentXraySha)
        } catch (t: Throwable) {
            log("START pipeline error: ${t.message}", t)
            stopPipeline("start_error")
        }
    }

    private fun stopPipeline(reason: String) {
        log("STOP pipeline begin reason=$reason")
        runCatching {
            host.requestVpnStopService()
            waitForVpnState("STOPPED", 10_000)
        }

        runCatching {
            val localCore = core
            if (localCore != null && localCore.getIsRunning()) {
                localCore.stopLoop()
            }
        }.onFailure {
            log("Xray stopLoop error: ${it.message}", it)
        }
    }

    private fun waitForVpnState(expected: String, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (ZNetVpnService.currentStateForUi == expected) return
            Thread.sleep(150)
        }
    }

    private fun isVpnRunningLike(): Boolean {
        val state = ZNetVpnService.currentStateForUi
        return state == "RUNNING" || state == "STARTING"
    }

    private fun resolveConfig(rawConfig: String): ResolvedConfig? {
        if (rawConfig.isBlank()) return null
        return when {
            rawConfig.startsWith("vless://", true) -> {
                val p = parseVless(rawConfig) ?: return null
                ResolvedConfig(p, p.remark)
            }
            rawConfig.startsWith("{") -> {
                val parsed = runCatching { JSONObject(rawConfig) }.getOrNull() ?: return null
                val fallback = VlessProfile(
                    id = "",
                    host = "",
                    port = 0,
                    network = "tcp",
                    security = "none",
                    sni = "",
                    pbk = "",
                    sid = "",
                    fp = "",
                    path = "/",
                    mode = "auto",
                    spiderX = "/",
                    flow = "",
                    serviceName = "",
                    remark = "json"
                )
                ResolvedConfig(fallback.copy(remark = "json"), "json", parsed.toString())
            }
            else -> {
                log("unsupported config input")
                null
            }
        }
    }

    private fun parseVless(uriString: String): VlessProfile? {
        return try {
            val uri = Uri.parse(uriString)
            val id = uri.userInfo?.trim().orEmpty()
            val host = uri.host?.trim().orEmpty()
            val port = uri.port
            if (id.isEmpty() || host.isEmpty() || port <= 0) return null

            val typeRaw = uri.getQueryParameter("type")?.trim()?.lowercase().orEmpty().ifEmpty { "tcp" }
            val network = when (typeRaw) {
                "tcp", "xhttp", "grpc", "ws" -> typeRaw
                else -> return null
            }

            VlessProfile(
                id = id,
                host = host,
                port = port,
                network = network,
                security = uri.getQueryParameter("security")?.trim()?.lowercase().orEmpty().ifEmpty { "reality" },
                sni = uri.getQueryParameter("sni")?.trim().orEmpty().ifEmpty { host },
                pbk = uri.getQueryParameter("pbk")?.trim().orEmpty(),
                sid = uri.getQueryParameter("sid")?.trim().orEmpty(),
                fp = uri.getQueryParameter("fp")?.trim().orEmpty().ifEmpty { "chrome" },
                path = decodeUrlParam(uri.getQueryParameter("path")).ifBlank { "/" },
                mode = uri.getQueryParameter("mode")?.trim().orEmpty().ifBlank { "auto" },
                spiderX = decodeUrlParam(uri.getQueryParameter("spx")).ifBlank { "/" },
                flow = uri.getQueryParameter("flow")?.trim().orEmpty(),
                serviceName = decodeUrlParam(uri.getQueryParameter("serviceName")).ifBlank { decodeUrlParam(uri.getQueryParameter("path")).trimStart('/') },
                remark = decodeUrlParam(uri.fragment)
            )
        } catch (_: Throwable) {
            null
        }
    }

    private fun buildXrayJson(
        p: VlessProfile,
        socksPort: Int,
        settings: SettingsStore.Settings
    ): String {
        if (p.id.isBlank() || p.host.isBlank() || p.port <= 0) {
            return defaultConfigJsonForPort(socksPort)
        }
        val user = JSONObject().apply {
            put("id", p.id)
            put("encryption", "none")
            if (p.flow.isNotBlank()) put("flow", p.flow)
        }

        val vnext = JSONObject().apply {
            put("address", p.host)
            put("port", p.port)
            put("users", JSONArray().put(user))
        }

        val stream = JSONObject().apply {
            put("security", p.security)
            put("network", p.network)
            if (p.security == "reality") {
                put("realitySettings", JSONObject().apply {
                    put("serverName", p.sni)
                    put("publicKey", p.pbk)
                    put("shortId", p.sid)
                    put("fingerprint", p.fp)
                    if (p.spiderX.isNotBlank()) put("spiderX", p.spiderX)
                })
            }
            when (p.network) {
                "xhttp" -> put("xhttpSettings", JSONObject().put("path", p.path).put("mode", p.mode))
                "grpc" -> put("grpcSettings", JSONObject().put("serviceName", p.serviceName))
                "ws" -> put("wsSettings", JSONObject().put("path", p.path))
            }
        }

        val proxy = JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "vless")
            put("settings", JSONObject().put("vnext", JSONArray().put(vnext)))
            put("streamSettings", stream)
        }

        val direct = JSONObject().apply {
            put("tag", "direct")
            put("protocol", "freedom")
            put("settings", JSONObject())
        }

        val inbound = JSONObject().apply {
            put("tag", "socks-in")
            put("listen", "127.0.0.1")
            put("port", socksPort)
            put("protocol", "socks")
            put("settings", JSONObject().put("udp", true))
        }

        val routingRules = JSONArray()
        val domains = settings.routingRules
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
        if (domains.isNotEmpty()) {
            routingRules.put(
                JSONObject()
                    .put("type", "field")
                    .put("domain", JSONArray().apply { domains.forEach { put(it) } })
                    .put("outboundTag", "proxy")
            )
            if (settings.routingMode == SettingsStore.ROUTING_MODE_ONLY_SELECTED) {
                routingRules.put(
                    JSONObject()
                        .put("type", "field")
                        .put("network", "tcp,udp")
                        .put("outboundTag", "direct")
                )
            }
        }

        return JSONObject().apply {
            put("log", JSONObject().put("loglevel", "warning"))
            put("inbounds", JSONArray().put(inbound))
            put("outbounds", JSONArray().put(proxy).put(direct))
            put("mux", JSONObject().put("enabled", false).put("concurrency", 0).put("xudpConcurrency", -1))
            put("routing", JSONObject().put("domainStrategy", "AsIs").put("rules", routingRules))
        }.toString()
    }

    private fun ensureMuxDisabled(config: String): String {
        return try {
            val root = JSONObject(config)
            val mux = root.optJSONObject("mux") ?: JSONObject()
            mux.put("enabled", false)
            mux.put("concurrency", 0)
            mux.put("xudpConcurrency", -1)
            root.put("mux", mux)
            root.toString()
        } catch (_: Throwable) {
            config
        }
    }

    private fun buildHevYaml(remark: String, settings: SettingsStore.Settings, socksPort: Int): String {
        val safeRemark = remark.replace("\n", " ")
        val dnsServers = parseDnsServers(settings.dns)
        val mtu = settings.mtu.coerceIn(1280, 1500)
        val dnsBlock = dnsServers.joinToString("\n") { "  - $it" }
        return buildString {
            appendLine("---")
            appendLine("# remark: $safeRemark")
            appendLine("tunnel:")
            appendLine("  name: tun0")
            appendLine("  mtu: $mtu")
            appendLine("  ipv4: 10.0.0.2/32")
            appendLine("  ipv6: 'fc00::1'")
            appendLine("socks5:")
            appendLine("  address: 127.0.0.1")
            appendLine("  port: $socksPort")
            appendLine("  udp: udp")
            appendLine("dns:")
            appendLine(dnsBlock)
            appendLine("misc:")
            appendLine("  log-level: info")
            appendLine("  log-file: stderr")
            appendLine("---")
        }
    }

    private fun parseDnsServers(raw: String): List<String> {
        val parsed = raw.split(',', ';', ' ', '\n', '\t')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        if (parsed.isNotEmpty()) return parsed
        return listOf("1.1.1.1", "8.8.8.8")
    }

    private fun writeAtomicAndFingerprint(file: File, bytes: ByteArray): FileFingerprint {
        file.parentFile?.mkdirs()
        val tmp = File(file.absolutePath + ".tmp")
        FileOutputStream(tmp).use {
            it.write(bytes)
            it.flush()
            runCatching { it.fd.sync() }
        }
        if (!tmp.renameTo(file)) {
            tmp.copyTo(file, overwrite = true)
            tmp.delete()
        }
        val finalBytes = file.readBytes()
        return FileFingerprint(file.absolutePath, file.length(), file.lastModified(), sha256(finalBytes))
    }

    private fun ensureCoreInitialized(): Boolean {
        core?.let { return true }
        synchronized(this) {
            core?.let { return true }
            if (coreInitAttempted) return false
            coreInitAttempted = true
            return try {
                Libv2ray.touch()
                Libv2ray.initCoreEnv(coreBaseDir.absolutePath, coreTmpDir.absolutePath)
                core = Libv2ray.newCoreController(V2rayCallback { msg -> log(msg) })
                true
            } catch (t: Throwable) {
                log("core init error: ${t.message}", t)
                false
            }
        }
    }

    private fun waitForSocksPort(host: String, port: Int, timeoutMs: Int, attempts: Int, delayMs: Long): Boolean {
        repeat(attempts) { i ->
            if (tryConnect(host, port, timeoutMs)) return true
            if (i < attempts - 1) Thread.sleep(delayMs)
        }
        return false
    }

    private fun tryConnect(host: String, port: Int, timeoutMs: Int): Boolean {
        return try {
            Socket().use { it.connect(InetSocketAddress(host, port), timeoutMs) }
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun pickAvailableSocksPort(preferredPort: Int): Int {
        if (!tryConnect("127.0.0.1", preferredPort, 120)) return preferredPort
        for (port in (preferredPort + 1)..(preferredPort + 32)) {
            if (!tryConnect("127.0.0.1", port, 120)) return port
        }
        return runCatching {
            ServerSocket(0).use { it.localPort }
        }.getOrDefault(preferredPort)
    }

    private fun importFromSubscriptionUrl(url: String) {
        runCatching {
            val load: () -> String = {
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 15000
                    requestMethod = "GET"
                }
                conn.connect()
                val text = conn.inputStream.bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
                conn.disconnect()
                text
            }
            val text = if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
                val task = FutureTask(load)
                executor.execute(task)
                task.get()
            } else {
                load()
            }
            importFromSubscriptionText(text, url)
        }.onFailure {
            log("subscription load error: ${it.message}", it)
        }
    }

    private fun importFromSubscriptionText(text: String, source: String) {
        var title = ""
        var status = ""
        var supportUrl = ""
        var announce = ""
        var announceUrl = ""
        var profileWebPageUrl = ""
        val parsed = mutableListOf<ProfileRepository.Profile>()

        text.lineSequence().forEach { line ->
            val v = line.trim()
            if (v.isBlank()) return@forEach
            if (v.startsWith("#profile-title:", true)) {
                title = decodeProfileTitle(v.substringAfter(':').trim())
                return@forEach
            }
            if (v.startsWith("#status:", true)) {
                status = v.substringAfter(':').trim()
                return@forEach
            }
            if (v.startsWith("#support-url:", true)) {
                supportUrl = v.substringAfter(':').trim()
                return@forEach
            }
            if (v.startsWith("#announce:", true)) {
                announce = v.substringAfter(':').trim()
                return@forEach
            }
            if (v.startsWith("#announce-url:", true)) {
                announceUrl = v.substringAfter(':').trim()
                return@forEach
            }
            if (v.startsWith("#profile-web-page-url:", true)) {
                profileWebPageUrl = v.substringAfter(':').trim()
                return@forEach
            }
            if (v.startsWith("#")) return@forEach
            if (v.startsWith("vless://", true)) {
                if (parsed.any { it.raw == v }) return@forEach
                val parsedName = extractServerDisplayNameFromVless(v)
                parsed.add(
                    ProfileRepository.Profile(
                        id = UUID.randomUUID().toString(),
                        name = parsedName.ifBlank { "Profile ${parsed.size + 1}" },
                        raw = v,
                        group = title,
                        source = source
                    )
                )
            }
        }

        if (parsed.isEmpty()) return

        val mutable = profileRepository.load().toMutableList()
        val bySource = parsed.map { it.source }.toSet()
        mutable.removeAll { existing ->
            bySource.contains(existing.source)
                || (isSubscriptionSource(existing.source) && isSubscriptionSource(source))
        }

        var fallbackCounter = 1
        val normalized = parsed.map { item ->
            if (item.name.isNotBlank() && !item.name.startsWith("Profile ")) {
                item
            } else {
                item.copy(name = title.ifBlank { "Profile ${fallbackCounter++}" })
            }
        }

        mutable.addAll(normalized)
        profileRepository.save(mutable)
        subscriptionPrefs.edit()
            .putString(KEY_META_PROFILE_TITLE, title)
            .putString(KEY_META_STATUS, status)
            .putString(KEY_META_SUPPORT_URL, supportUrl)
            .putString(KEY_META_ANNOUNCE, announce)
            .putString(KEY_META_ANNOUNCE_URL, announceUrl)
            .putString(KEY_META_PROFILE_WEB_PAGE_URL, profileWebPageUrl)
            .putString(KEY_META_SUBSCRIPTION_URL, source)
            .putLong(KEY_META_LAST_SYNC_TS, System.currentTimeMillis())
            .apply()
        if (selectedProfileId == null && mutable.isNotEmpty()) {
            selectedProfileId = mutable.first().id
            selectedProfilePrefs.edit().putString(KEY_SELECTED_PROFILE_ID, selectedProfileId).apply()
        }
    }

    private fun extractServerDisplayNameFromVless(rawUrl: String): String {
        val fragmentEncoded = rawUrl.substringAfter('#', "").trim()
        if (fragmentEncoded.isBlank()) return fallbackServerName(rawUrl)
        val decoded = decodeUrlParam(fragmentEncoded)
        val withoutFlag = decoded.replace(FLAG_AT_START_REGEX, "").trim()
        val firstPart = withoutFlag.split('|').firstOrNull().orEmpty().trim()
        val cleaned = firstPart.replace(ICON_CLEANUP_REGEX, "").trim()
        return cleaned.ifBlank { fallbackServerName(rawUrl) }
    }

    private fun fallbackServerName(rawUrl: String): String {
        val uri = runCatching { Uri.parse(rawUrl) }.getOrNull()
        val host = uri?.host.orEmpty().trim()
        val port = uri?.port ?: -1
        return if (host.isNotBlank() && port > 0) "$host:$port" else "Profile"
    }

    private fun isSubscriptionSource(source: String): Boolean {
        val s = source.trim().lowercase()
        return (s.startsWith("https://") || s.startsWith("http://")) && s.contains("/subscription/")
    }

    private fun decodeProfileTitle(value: String): String {
        return if (value.startsWith("base64:", true)) {
            val encoded = value.substringAfter(':').trim()
            runCatching { String(android.util.Base64.decode(encoded, android.util.Base64.DEFAULT), StandardCharsets.UTF_8) }.getOrDefault(value)
        } else {
            value
        }
    }

    private fun decodeUrlParam(value: String?): String {
        if (value.isNullOrEmpty()) return ""
        return try { URLDecoder.decode(value, StandardCharsets.UTF_8.name()) } catch (_: Throwable) { value }
    }

    private fun sha256(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun log(message: String, throwable: Throwable? = null) {
        if (throwable == null) {
            AppLog.i(TAG, message)
            Log.i(TAG, message)
        } else {
            AppLog.e(TAG, message, throwable)
            Log.e(TAG, message, throwable)
        }
    }

    private fun runInWorker(block: () -> Unit) {
        if (!executor.isShutdown) executor.execute(block)
    }

    private fun bytesToMbps(bytesPerSec: Long): Double {
        return (bytesPerSec.toDouble() * 8.0) / 1_000_000.0
    }

    private fun probePingMs(): Long {
        val start = SystemClock.elapsedRealtime()
        return runCatching {
            Socket().use { socket ->
                socket.connect(InetSocketAddress("1.1.1.1", 443), 900)
            }
            max(1L, SystemClock.elapsedRealtime() - start)
        }.getOrElse { -1L }
    }

    private data class VlessProfile(
        val id: String,
        val host: String,
        val port: Int,
        val network: String,
        val security: String,
        val sni: String,
        val pbk: String,
        val sid: String,
        val fp: String,
        val path: String,
        val mode: String,
        val spiderX: String,
        val flow: String,
        val serviceName: String,
        val remark: String,
    )

    private data class ResolvedConfig(val profile: VlessProfile, val remark: String, val rawJson: String? = null)

    private data class FileFingerprint(val path: String, val size: Long, val mtime: Long, val sha256: String)

    private fun JSONObject?.extractConfigTextOrNull(): String? {
        if (this == null) return null
        val candidates = listOf(
            optString("configText"),
            optString("serverUrl"),
            optString("vless"),
            optString("vlessUrl"),
            optString("url"),
        )
        return candidates.firstOrNull { it.isNotBlank() }?.trim()
    }

    companion object {
        private const val TAG = "VpnFacade"
        private const val KEY_SELECTED_PROFILE_ID = "selected_profile_id"
        private const val KEY_META_PROFILE_TITLE = "profile_title"
        private const val KEY_META_STATUS = "status"
        private const val KEY_META_SUPPORT_URL = "support_url"
        private const val KEY_META_ANNOUNCE = "announce"
        private const val KEY_META_ANNOUNCE_URL = "announce_url"
        private const val KEY_META_PROFILE_WEB_PAGE_URL = "profile_web_page_url"
        private const val KEY_META_SUBSCRIPTION_URL = "subscription_url"
        private const val KEY_META_LAST_SYNC_TS = "last_sync_ts"
        private const val ONE_HOUR_MS = 60L * 60L * 1000L
        private val FLAG_AT_START_REGEX = Regex("^[\\uD83C][\\uDDE6-\\uDDFF][\\uD83C][\\uDDE6-\\uDDFF]\\s*")
        private val ICON_CLEANUP_REGEX = Regex("[\\uD83C-\\uDBFF\\uDC00-\\uDFFF\\u2600-\\u27BF\\uFE0F\\u200D]")

        private val globalActionInFlight = AtomicBoolean(false)

        private val defaultConfigJson = """
        {
          "log": {"loglevel": "warning"},
          "inbounds": [{"tag":"socks-in","listen":"127.0.0.1","port":10808,"protocol":"socks","settings":{"udp":true}}],
          "outbounds": [{"tag":"direct","protocol":"freedom","settings":{}}],
          "mux": {"enabled": false, "concurrency": 0, "xudpConcurrency": -1},
          "routing": {"domainStrategy":"AsIs","rules":[]}
        }
        """.trimIndent()

        private fun defaultConfigJsonForPort(port: Int): String {
            return """
            {
              "log": {"loglevel": "warning"},
              "inbounds": [{"tag":"socks-in","listen":"127.0.0.1","port":$port,"protocol":"socks","settings":{"udp":true}}],
              "outbounds": [{"tag":"direct","protocol":"freedom","settings":{}}],
              "mux": {"enabled": false, "concurrency": 0, "xudpConcurrency": -1},
              "routing": {"domainStrategy":"AsIs","rules":[]}
            }
            """.trimIndent()
        }
    }
}
