package com.example.v2raylitetest

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.ListView
import android.widget.TextView
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import libv2ray.CoreController
import libv2ray.Libv2ray
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : AppCompatActivity() {

    private lateinit var statusText: TextView
    private lateinit var inputConfig: EditText
    private lateinit var inputTarget: EditText
    private lateinit var btnToggle: Button
    private lateinit var btnImport: Button
    private lateinit var btnAdd: Button
    private lateinit var btnVersion: Button
    private lateinit var btnMeasure: Button
    private lateinit var btnOpenLogs: Button
    private lateinit var profileList: ListView

    private lateinit var vpnPermissionLauncher: ActivityResultLauncher<Intent>
    private lateinit var notificationPermissionLauncher: ActivityResultLauncher<String>

    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val actionInFlight = AtomicBoolean(false)

    @Volatile private var core: CoreController? = null
    @Volatile private var coreInitAttempted = false
    @Volatile private var pendingHevYaml: String? = null
    @Volatile private var currentRemark: String = "-"
    @Volatile private var currentXraySha: String = "-"
    @Volatile private var currentHevSha: String = "-"
    @Volatile private var selectedProfileId: String? = null
    @Volatile private var activityAlive = true

    private lateinit var coreBaseDir: File
    private lateinit var coreTmpDir: File
    private lateinit var configRepository: ConfigRepository
    private lateinit var profileRepository: ProfileRepository

    private val profiles = mutableListOf<ProfileRepository.Profile>()
    private val delayById = mutableMapOf<String, Long>()
    private lateinit var profileAdapter: ArrayAdapter<String>

    private val statusHandler = Handler(Looper.getMainLooper())
    private val statusTicker = object : Runnable {
        override fun run() {
            updateStatusText()
            statusHandler.postDelayed(this, 1000L)
        }
    }

    private val defaultConfigJson = """
        {
          "log": {"loglevel": "debug"},
          "inbounds": [{"tag":"socks-in","listen":"127.0.0.1","port":10808,"protocol":"socks","settings":{"udp":true}}],
          "outbounds": [{"tag":"direct","protocol":"freedom","settings":{}}],
          "mux": {"enabled": false, "concurrency": 0, "xudpConcurrency": -1},
          "routing": {"domainStrategy":"AsIs","rules":[]}
        }
    """.trimIndent()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        vpnPermissionLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) {
                log("VPN permission granted")
                ensureNotificationPermissionAndStartService()
            } else {
                log("VPN permission denied")
            }
        }

        notificationPermissionLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            log(if (granted) "Notification permission granted" else "Notification permission denied")
            startMyVpnService()
        }

        statusText = findViewById(R.id.statusText)
        inputConfig = findViewById(R.id.inputConfig)
        inputTarget = findViewById(R.id.inputTarget)
        btnToggle = findViewById(R.id.btnStart)
        btnImport = findViewById(R.id.btnImport)
        btnAdd = findViewById(R.id.btnAdd)
        btnVersion = findViewById(R.id.btnVersion)
        btnMeasure = findViewById(R.id.btnMeasure)
        btnOpenLogs = findViewById(R.id.btnOpenLogs)
        profileList = findViewById(R.id.profileList)

        configRepository = ConfigRepository(this)
        configRepository.ensureDefault()
        profileRepository = ProfileRepository(this)

        profileAdapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, mutableListOf())
        profileList.adapter = profileAdapter

        coreBaseDir = File(filesDir, "v2ray")
        coreTmpDir = File(cacheDir, "v2ray-tmp")
        coreBaseDir.mkdirs()
        coreTmpDir.mkdirs()

        loadProfiles()
        renderProfiles()

        profileList.setOnItemClickListener { _, _, pos, _ ->
            val p = profiles.getOrNull(pos) ?: return@setOnItemClickListener
            selectedProfileId = p.id
            renderProfiles()
            log("selected profile: ${p.name}")
            if (isVpnRunningLike()) restartWithProfile(p)
        }

        btnToggle.setOnClickListener {
            if (!actionInFlight.compareAndSet(false, true)) {
                log("action already in progress")
                return@setOnClickListener
            }
            runInWorker {
                try {
                    if (isVpnRunningLike()) {
                        stopPipeline("user_toggle_stop")
                    } else {
                        val raw = selectedProfile()?.raw ?: inputConfig.text.toString().trim()
                        if (raw.isBlank()) {
                            log("add/select profile first")
                        } else {
                            startPipeline(raw)
                        }
                    }
                } finally {
                    actionInFlight.set(false)
                    updateStatusText()
                }
            }
        }

        val doImport = {
            val input = inputConfig.text.toString().trim()
            if (input.isBlank()) {
                log("input is empty")
            } else {
                runInWorker {
                    importProfiles(input)
                    renderProfiles()
                    updateStatusText()
                }
            }
        }
        btnImport.setOnClickListener { doImport() }
        btnAdd.setOnClickListener { doImport() }

        btnVersion.setOnClickListener {
            runInWorker {
                if (!ensureCoreInitialized()) return@runInWorker
                runCatching { Libv2ray.checkVersionX() }
                    .onSuccess { log("version: $it") }
                    .onFailure { log("version error: ${it.message}", it) }
            }
        }

        btnMeasure.setOnClickListener {
            runInWorker {
                checkDelaysForProfiles()
                renderProfiles()
            }
        }

        btnOpenLogs.setOnClickListener {
            startActivity(Intent(this, LogsActivity::class.java))
        }

        statusHandler.post(statusTicker)
        updateStatusText()
    }

    override fun onDestroy() {
        super.onDestroy()
        activityAlive = false
        statusHandler.removeCallbacks(statusTicker)
        runInWorker { stopPipeline("activity_destroy") }
        executor.shutdownNow()
    }

    private fun restartWithProfile(profile: ProfileRepository.Profile) {
        runInWorker {
            if (!actionInFlight.compareAndSet(false, true)) return@runInWorker
            try {
                startPipeline(profile.raw)
            } finally {
                actionInFlight.set(false)
                updateStatusText()
            }
        }
    }

    private fun loadProfiles() {
        profiles.clear()
        profiles.addAll(profileRepository.load())
        if (profiles.isNotEmpty() && selectedProfileId == null) {
            selectedProfileId = profiles.first().id
        }
    }

    private fun saveProfiles() {
        profileRepository.save(profiles)
    }

    private fun selectedProfile(): ProfileRepository.Profile? {
        val id = selectedProfileId ?: return null
        return profiles.firstOrNull { it.id == id }
    }

    private fun renderProfiles() {
        runOnUiThread {
            if (!activityAlive) return@runOnUiThread
            val rows = profiles.map { p ->
                val selected = if (p.id == selectedProfileId) "[?] " else "[ ] "
                val delay = delayById[p.id]?.let { " ${it}ms" } ?: ""
                val type = if (p.raw.startsWith("{")) "JSON" else "VLESS/${Uri.parse(p.raw).getQueryParameter("type") ?: "tcp"}"
                "$selected${p.name}  $type$delay"
            }
            profileAdapter.clear()
            profileAdapter.addAll(rows)
            profileAdapter.notifyDataSetChanged()
        }
    }

    private fun importProfiles(input: String) {
        when {
            input.startsWith("http://", true) || input.startsWith("https://", true) -> importFromSubscriptionUrl(input)
            input.startsWith("vless://", true) -> addVlessProfile(input, "", "manual")
            input.contains("vless://", true) -> importFromSubscriptionText(input, "text")
            input.startsWith("{") -> {
                val p = ProfileRepository.Profile(
                    id = UUID.randomUUID().toString(),
                    name = "JSON ${System.currentTimeMillis()}",
                    raw = input,
                    group = "json",
                    source = "manual"
                )
                profiles.add(p)
                if (selectedProfileId == null) selectedProfileId = p.id
                saveProfiles()
                log("imported json profile")
            }
            else -> log("unsupported input: use vless://, subscription url or text")
        }
    }

    private fun importFromSubscriptionUrl(url: String) {
        runCatching {
            log("loading subscription: $url")
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15000
                readTimeout = 15000
                requestMethod = "GET"
            }
            conn.connect()
            val text = conn.inputStream.bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
            conn.disconnect()
            importFromSubscriptionText(text, url)
        }.onFailure {
            log("subscription load error: ${it.message}", it)
        }
    }

    private fun importFromSubscriptionText(text: String, source: String) {
        var title = ""
        var count = 0

        text.lineSequence().forEach { line ->
            val v = line.trim()
            if (v.isBlank()) return@forEach
            if (v.startsWith("#profile-title:", true)) {
                title = decodeProfileTitle(v.substringAfter(':').trim())
                return@forEach
            }
            if (v.startsWith("#")) return@forEach
            if (v.startsWith("vless://", true)) {
                if (addVlessProfile(v, title, source)) count++
            }
        }

        if (count > 0) {
            saveProfiles()
            log("subscription imported: $count")
        } else {
            log("subscription has no new profiles")
        }
    }

    private fun decodeProfileTitle(value: String): String {
        return if (value.startsWith("base64:", true)) {
            val encoded = value.substringAfter(':').trim()
            runCatching { String(Base64.decode(encoded, Base64.DEFAULT), StandardCharsets.UTF_8) }.getOrDefault(value)
        } else {
            value
        }
    }

    private fun addVlessProfile(raw: String, group: String, source: String): Boolean {
        if (profiles.any { it.raw == raw }) return false

        val parsed = parseVless(raw)
        val name = when {
            parsed == null -> "VLESS ${profiles.size + 1}"
            parsed.remark.isNotBlank() -> parsed.remark
            else -> "${parsed.host}:${parsed.port}"
        }

        val p = ProfileRepository.Profile(
            id = UUID.randomUUID().toString(),
            name = name,
            raw = raw,
            group = group,
            source = source
        )
        profiles.add(p)
        if (selectedProfileId == null) selectedProfileId = p.id
        saveProfiles()
        log("imported profile: ${p.name}")
        return true
    }

    private fun checkDelaysForProfiles() {
        if (profiles.isEmpty()) {
            log("no profiles")
            return
        }
        val target = inputTarget.text.toString().trim().ifBlank { "https://www.google.com/generate_204" }
        profiles.forEach { p ->
            runCatching {
                val resolved = resolveConfig(p.raw) ?: return@runCatching
                val finalJson = ensureMuxDisabled(resolved.xrayJson)
                val ms = Libv2ray.measureOutboundDelay(finalJson, target)
                delayById[p.id] = ms
                log("delay ${p.name}: ${ms}ms")
            }.onFailure {
                log("delay ${p.name} error: ${it.message}")
            }
        }
    }

    private fun startPipeline(rawInput: String) {
        try {
            log("START pipeline begin")
            stopPipeline("pre_start_cleanup")

            val resolved = resolveConfig(rawInput.trim()) ?: return
            val finalJson = ensureMuxDisabled(resolved.xrayJson)
            val hevYaml = buildHevYaml(resolved.remark)

            val xrayFile = File(filesDir, "xray_config.json")
            val xrayFp = writeAtomicAndFingerprint(xrayFile, finalJson.toByteArray(StandardCharsets.UTF_8))
            log("CONFIG write xray path=${xrayFp.path} size=${xrayFp.size} mtime=${xrayFp.mtime} sha256=${xrayFp.sha256}")

            configRepository.writeAtomic(hevYaml)
            val hevFp = configRepository.fingerprint()
            log("CONFIG write hev path=${hevFp.path} size=${hevFp.size} mtime=${hevFp.lastModified} sha256=${hevFp.sha256}")

            selectedProfileId = profiles.firstOrNull { it.raw == rawInput }?.id ?: selectedProfileId
            currentRemark = selectedProfile()?.name ?: resolved.remark.ifBlank { "-" }
            currentXraySha = xrayFp.sha256
            currentHevSha = hevFp.sha256
            pendingHevYaml = hevYaml

            logOutboundSummary(finalJson)
            renderProfiles()
            updateStatusText()

            if (!ensureCoreInitialized()) return
            val localCore = core ?: return
            localCore.startLoop(finalJson, Build.VERSION.SDK_INT)
            log("Xray startLoop entered")

            if (!waitForSocksPort("127.0.0.1", 10808, 500, 20, 250)) {
                log("SOCKS port 10808 did NOT open")
                stopPipeline("socks_not_up")
                return
            }
            log("SOCKS port 10808 is UP")
            runOnUiThread { if (activityAlive) requestVpnPermissionAndStartService() }
            log("START pipeline end")
        } catch (t: Throwable) {
            log("START pipeline error: ${t.message}", t)
            stopPipeline("start_error")
        }
    }

    private fun stopPipeline(reason: String) {
        log("STOP pipeline begin reason=$reason")
        try {
            requestVpnStop()
            waitForVpnState("STOPPED", 10_000)
        } catch (t: Throwable) {
            log("vpn stop request error: ${t.message}", t)
        }

        try {
            val localCore = core
            if (localCore != null && localCore.getIsRunning()) {
                localCore.stopLoop()
                log("Xray stopLoop returned")
            } else {
                log("Xray already stopped")
            }
        } catch (t: Throwable) {
            log("Xray stopLoop error: ${t.message}", t)
        }
        log("STOP pipeline end reason=$reason")
    }

    private fun resolveConfig(rawConfig: String): ResolvedConfig? {
        if (rawConfig.isBlank()) return ResolvedConfig(defaultConfigJson, "default")
        return when {
            rawConfig.startsWith("vless://", true) -> {
                val p = parseVless(rawConfig) ?: return null
                ResolvedConfig(buildXrayJson(p), p.remark)
            }
            rawConfig.startsWith("{") -> ResolvedConfig(rawConfig, "json")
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
                flow = uri.getQueryParameter("flow")?.trim().orEmpty(),
                serviceName = decodeUrlParam(uri.getQueryParameter("serviceName")).ifBlank { decodeUrlParam(uri.getQueryParameter("path")).trimStart('/') },
                remark = decodeUrlParam(uri.fragment)
            )
        } catch (_: Throwable) {
            null
        }
    }

    private fun buildXrayJson(p: VlessProfile): String {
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
            put("port", 10808)
            put("protocol", "socks")
            put("settings", JSONObject().put("udp", true))
        }

        return JSONObject().apply {
            put("log", JSONObject().put("loglevel", "debug"))
            put("inbounds", JSONArray().put(inbound))
            put("outbounds", JSONArray().put(proxy).put(direct))
            put("mux", JSONObject().put("enabled", false).put("concurrency", 0).put("xudpConcurrency", -1))
            put("routing", JSONObject().put("domainStrategy", "AsIs").put("rules", JSONArray()))
        }.toString()
    }

    private fun buildHevYaml(remark: String): String {
        val safeRemark = remark.replace("\n", " ")
        return """
            ---
            # remark: $safeRemark
            tunnel:
              name: tun0
              mtu: 1500
              ipv4: 10.0.0.2/32
            socks5:
              address: 127.0.0.1
              port: 10808
              udp: udp
            misc:
              log-level: debug
              log-file: stderr
            ---
        """.trimIndent()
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

    private fun logOutboundSummary(config: String) {
        runCatching {
            val root = JSONObject(config)
            val outbounds = root.optJSONArray("outbounds") ?: return
            for (i in 0 until outbounds.length()) {
                val outbound = outbounds.optJSONObject(i) ?: continue
                if (outbound.optString("tag") != "proxy") continue
                val vnext = outbound.optJSONObject("settings")?.optJSONArray("vnext")?.optJSONObject(0)
                val address = vnext?.optString("address") ?: "-"
                val port = vnext?.optInt("port") ?: -1
                val network = outbound.optJSONObject("streamSettings")?.optString("network") ?: "-"
                log("Xray outbound proxy address=$address port=$port network=$network")
            }
        }
    }

    private fun requestVpnPermissionAndStartService() {
        val intent = VpnService.prepare(this)
        if (intent != null) {
            log("VPN prepare = INTENT")
            runOnUiThread { vpnPermissionLauncher.launch(intent) }
        } else {
            log("VPN prepare = NULL (already granted)")
            runOnUiThread { ensureNotificationPermissionAndStartService() }
        }
    }

    private fun ensureNotificationPermissionAndStartService() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            if (granted) {
                log("Notification permission granted")
                startMyVpnService()
            } else {
                log("Requesting notification permission")
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        } else {
            startMyVpnService()
        }
    }

    private fun startMyVpnService() {
        runCatching {
            log("Starting ZNetVpnService")
            val i = Intent(this, ZNetVpnService::class.java).apply {
                action = ZNetVpnService.ACTION_START
                putExtra(ZNetVpnService.EXTRA_CONFIG_TEXT, pendingHevYaml)
                putExtra(ZNetVpnService.EXTRA_REMARK, currentRemark)
                putExtra(ZNetVpnService.EXTRA_XRAY_SHA256, currentXraySha)
            }
            ContextCompat.startForegroundService(this, i)
            log("VPN service start requested")
            runInWorker { waitForVpnState("RUNNING", 10_000) }
        }.onFailure { log("failed to start VPN service: ${it.message}", it) }
    }

    private fun requestVpnStop() {
        runCatching {
            val i = Intent(this, ZNetVpnService::class.java).apply { action = ZNetVpnService.ACTION_STOP }
            startService(i)
            log("VPN service stop requested")
        }.onFailure { log("failed to request VPN stop: ${it.message}", it) }
    }

    private fun waitForVpnState(expected: String, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            val state = ZNetVpnService.currentStateForUi
            if (state == expected) {
                log("VPN state reached $expected")
                return
            }
            Thread.sleep(150)
        }
        log("VPN state wait timeout expected=$expected actual=${ZNetVpnService.currentStateForUi}")
    }

    private fun isVpnRunningLike(): Boolean {
        val state = ZNetVpnService.currentStateForUi
        return state == "RUNNING" || state == "STARTING"
    }

    private fun updateStatusText() {
        val vpnState = ZNetVpnService.currentStateForUi
        val selectedName = selectedProfile()?.name ?: "-"
        val text = "state=$vpnState\nselected=$selectedName\nremark=$currentRemark\nxray_sha256=$currentXraySha\nhev_sha256=$currentHevSha"
        runOnUiThread {
            if (!activityAlive) return@runOnUiThread
            statusText.text = text
            btnToggle.text = if (isVpnRunningLike()) "Disconnect" else "Connect"
        }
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
                log("core initialized")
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
            if (i < attempts - 1) {
                try {
                    Thread.sleep(delayMs)
                } catch (_: InterruptedException) {
                    return false
                }
            }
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
        } else {
            AppLog.e(TAG, message, throwable)
        }
    }

    private fun runInWorker(block: () -> Unit) {
        try {
            if (executor.isShutdown) return
            executor.execute(block)
        } catch (t: RejectedExecutionException) {
            log("executor rejected task: ${t.message}", t)
        }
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
        val flow: String,
        val serviceName: String,
        val remark: String
    )

    private data class ResolvedConfig(val xrayJson: String, val remark: String)

    private data class FileFingerprint(val path: String, val size: Long, val mtime: Long, val sha256: String)

    companion object {
        private const val TAG = "V2rayLiteTest"
    }
}
