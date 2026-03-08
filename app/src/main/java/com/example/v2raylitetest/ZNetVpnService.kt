package com.example.v2raylitetest

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.VpnService
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.Handler
import android.os.SystemClock
import android.service.quicksettings.TileService
import android.net.TrafficStats
import androidx.core.app.NotificationCompat
import com.example.v2raylitetest.settings.SettingsStore
import com.znet.hev.HevTunNative
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

class ZNetVpnService : VpnService() {

    private enum class State {
        IDLE,
        STARTING,
        RUNNING,
        STOPPING,
        STOPPED,
        ERROR
    }

    private val opLock = Any()
    private val opExecutor: ExecutorService = Executors.newSingleThreadExecutor()

    @Volatile
    private var state: State = State.IDLE

    private var tunPfd: ParcelFileDescriptor? = null
    private var nativeExecutor: ExecutorService? = null
    private var nativeFuture: Future<*>? = null
    private var lastAppliedSha256: String? = null

    private lateinit var configRepository: ConfigRepository
    private lateinit var settingsStore: SettingsStore
    @Volatile
    private var isForegroundStarted: Boolean = false
    private val uiHandler = Handler(Looper.getMainLooper())
    @Volatile
    private var trafficTickerRunning: Boolean = false
    @Volatile
    private var lastTrafficRxBytes: Long = TrafficStats.getTotalRxBytes().coerceAtLeast(0L)
    @Volatile
    private var lastTrafficTxBytes: Long = TrafficStats.getTotalTxBytes().coerceAtLeast(0L)
    @Volatile
    private var lastTrafficTsMs: Long = SystemClock.elapsedRealtime()
    private val trafficTicker = object : Runnable {
        override fun run() {
            runCatching { updateForegroundNotification() }
            if (trafficTickerRunning) {
                uiHandler.postDelayed(this, 1_000L)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        configRepository = ConfigRepository(this)
        settingsStore = SettingsStore(this)
        configRepository.ensureDefault()
        val persistedState = VpnRuntimeStateStore.readState(this)
        if (persistedState.isNotBlank()) {
            currentStateForUi = persistedState
        }
        logConfigFingerprint("onCreate")
        logI(TAG, "onCreate complete")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START
        logI(TAG, "onStartCommand action=$action state=$state")

        if (action == ACTION_START) {
            runCatching { startAsForegroundIfNeeded() }
                .onFailure { logE(TAG, "startAsForegroundIfNeeded failed", it) }
        }

        opExecutor.execute {
            try {
                synchronized(opLock) {
                    when (action) {
                        ACTION_STOP -> stopFully("action_stop", stopServiceSelf = true)
                        ACTION_START -> {
                            val remark = intent?.getStringExtra(EXTRA_REMARK).orEmpty()
                            val xraySha = intent?.getStringExtra(EXTRA_XRAY_SHA256).orEmpty()
                            if (remark.isNotEmpty()) currentRemarkForUi = remark
                            if (xraySha.isNotEmpty()) currentXrayShaForUi = xraySha
                            val providedYaml = intent?.getStringExtra(EXTRA_CONFIG_TEXT)
                            if ((state == State.RUNNING || state == State.STARTING) && providedYaml.isNullOrBlank()) {
                                logI(TAG, "ACTION_START ignored: VPN already active and no new config provided")
                                return@synchronized
                            }
                            if (providedYaml != null) {
                                applyYamlIfValid(providedYaml, "extra")
                            }
                            stopFully(
                                reason = "pre_start_cleanup",
                                stopServiceSelf = false,
                                keepForeground = true
                            )
                            val yaml = configRepository.readOrDefault()
                            if (!configRepository.isYamlValid(yaml)) {
                                setState(State.ERROR, "start blocked: invalid YAML")
                            } else {
                                val fp = configRepository.fingerprint()
                                logConfigFingerprint("action_start/pre-start")
                                startFully(yaml, fp.sha256, "action_start")
                            }
                        }
                        else -> {
                            logW(TAG, "Unknown action: $action")
                        }
                    }
                }
            } catch (t: Throwable) {
                logE(TAG, "onStartCommand worker failed action=$action", t)
                setState(State.ERROR, "worker exception: ${t.message}")
            }
        }

        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? {
        return super.onBind(intent)
    }

    override fun onRevoke() {
        logI(TAG, "onRevoke called")
        opExecutor.execute {
            synchronized(opLock) {
                stopFully("onRevoke", stopServiceSelf = true)
            }
        }
        super.onRevoke()
    }

    override fun onDestroy() {
        logI(TAG, "onDestroy called")
        runCatching {
            synchronized(opLock) {
                stopFully("onDestroy", stopServiceSelf = false)
            }
        }.onFailure {
            logE(TAG, "onDestroy cleanup failed", it)
        }
        opExecutor.shutdownNow()
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        val running = state == State.RUNNING || state == State.STARTING
        if (!running) return
        logI(TAG, "onTaskRemoved: keep service alive (no restart while RUNNING)")
    }

    private fun applyYamlIfValid(text: String, source: String) {
        if (!configRepository.isYamlValid(text)) {
            logE(TAG, "CONFIG invalid from caller; rejected")
            return
        }
        configRepository.writeAtomic(text)
        logConfigFingerprint("applyYamlIfValid source=$source")
    }

    private fun startFully(yaml: String, sha256: String, reason: String) {
        setState(State.STARTING, "start begin reason=$reason")
        logI(TAG, "CONFIG startFully sha256=$sha256")

        if (!HevTunNative.isLoaded()) {
            setState(State.ERROR, "HevBridge.load failed: ${HevTunNative.loadErrorMessage()}")
            return
        }

        try {
            val settings = settingsStore.read()
            val mtu = settings.mtu.coerceIn(1280, 1500)
            val dnsServers = parseDnsServers(settings.dns)
            val builder = Builder()
                .setSession("Z-NET")
                .setMtu(mtu)
                .addAddress("10.0.0.2", 32)
                .addRoute("0.0.0.0", 0)
            runCatching {
                builder.addAddress("fc00::1", 128)
                builder.addRoute("::", 0)
            }.onFailure {
                logW(TAG, "IPv6 route setup skipped: ${it.message}")
            }

            dnsServers.forEach { dns ->
                runCatching { builder.addDnsServer(dns) }
                    .onFailure { logW(TAG, "skip bad dns '$dns': ${it.message}") }
            }
            if (dnsServers.isEmpty()) {
                builder.addDnsServer("1.1.1.1")
                builder.addDnsServer("8.8.8.8")
            }

            applyRoutingMode(builder, settings)

            val pfd = builder.establish()
            if (pfd == null) {
                throw IllegalStateException("establish() returned null")
            }

            tunPfd = pfd
            val tunFd = pfd.fd
            logI(TAG, "VPN established ok, tun fd=$tunFd")
            logConfigFingerprint("startFully")

            nativeExecutor = Executors.newSingleThreadExecutor()
            nativeFuture = nativeExecutor?.submit {
                try {
                    logI(TAG, "start hev thread")
                    val ret = HevTunNative.start(yaml, tunFd)
                    logI(TAG, "HevTunNative.start returned ret=$ret")
                } catch (t: Throwable) {
                    logE(TAG, "HevTunNative.start failed", t)
                }
            }

            lastAppliedSha256 = sha256
            setState(State.RUNNING, "start end")
            startTrafficTicker()
        } catch (t: Throwable) {
            logE(TAG, "startFully failed", t)
            setState(State.ERROR, "start error: ${t.message}")
            stopFully("start_rollback", stopServiceSelf = false)
        }
    }

    private fun stopFully(reason: String, stopServiceSelf: Boolean, keepForeground: Boolean = false) {
        if (state == State.STOPPED || state == State.IDLE) {
            if (!keepForeground) {
                cleanupForegroundIfNeeded(stopServiceSelf)
            }
            setState(State.STOPPED, "stop noop reason=$reason")
            return
        }

        setState(State.STOPPING, "stop begin reason=$reason")

        try {
            if (HevTunNative.isLoaded()) {
                val stopRet = HevTunNative.stop()
                logI(TAG, "HevTunNative.stop ret=$stopRet")
            } else {
                logW(TAG, "Skip HevTunNative.stop: library not loaded")
            }
        } catch (t: Throwable) {
            logE(TAG, "HevTunNative.stop failed", t)
        }

        try {
            tunPfd?.close()
            logI(TAG, "tun pfd closed")
        } catch (t: Throwable) {
            logE(TAG, "tun close failed", t)
        } finally {
            tunPfd = null
        }

        val future = nativeFuture
        if (future != null) {
            try {
                future.get(NATIVE_JOIN_TIMEOUT_SEC, TimeUnit.SECONDS)
                logI(TAG, "native thread joined")
            } catch (t: TimeoutException) {
                logW(TAG, "native join timeout, cancelling")
                future.cancel(true)
            } catch (t: Throwable) {
                logW(TAG, "native future wait error: ${t.message}")
            }
        }

        val ne = nativeExecutor
        if (ne != null) {
            ne.shutdown()
            if (!ne.awaitTermination(EXECUTOR_TERMINATION_TIMEOUT_SEC, TimeUnit.SECONDS)) {
                logW(TAG, "nativeExecutor termination timeout, shutdownNow")
                ne.shutdownNow()
            }
        }

        nativeFuture = null
        nativeExecutor = null
        lastAppliedSha256 = null

        if (!keepForeground) {
            cleanupForegroundIfNeeded(stopServiceSelf)
        }
        setState(State.STOPPED, "stop end")
    }

    private fun cleanupForegroundIfNeeded(stopServiceSelf: Boolean) {
        stopTrafficTicker()
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
            isForegroundStarted = false
        } catch (t: Throwable) {
            logW(TAG, "stopForeground failed: ${t.message}")
        }
        runCatching {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.cancel(LEGACY_NOTIFICATION_STATUS_ID)
        }

        if (stopServiceSelf) {
            stopSelf()
        }
    }

    private fun startAsForegroundIfNeeded() {
        if (isForegroundStarted) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val foregroundChannel = NotificationChannel(
                CHANNEL_ID,
                "Z-NET VPN Service",
                NotificationManager.IMPORTANCE_DEFAULT
            )
            foregroundChannel.description = "Foreground VPN service channel"
            manager.createNotificationChannel(foregroundChannel)
        }

        val notification = buildForegroundNotification()

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        isForegroundStarted = true
        updateForegroundNotification()
    }

    private fun startTrafficTicker() {
        if (trafficTickerRunning) return
        trafficTickerRunning = true
        uiHandler.removeCallbacks(trafficTicker)
        uiHandler.post(trafficTicker)
    }

    private fun stopTrafficTicker() {
        trafficTickerRunning = false
        uiHandler.removeCallbacks(trafficTicker)
    }

    private fun updateForegroundNotification() {
        if (!isForegroundStarted) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val foreground = buildForegroundNotification()
        runCatching { manager.notify(NOTIFICATION_ID, foreground) }
            .onFailure { logE(TAG, "notify foreground failed", it) }
        runCatching { manager.cancel(LEGACY_NOTIFICATION_STATUS_ID) }
    }

    private fun buildForegroundNotification(): Notification {
        val contentTitle = buildNotificationTitle()
        val contentText = buildNotificationText()
        val stopIntent = Intent(this, ZNetVpnService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            9404,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val openIntent = Intent(this, WebUiActivity::class.java).apply {
            action = Intent.ACTION_MAIN
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(VpnQuickTileService.EXTRA_OPEN_SCREEN, "connection")
            putExtra(VpnQuickTileService.EXTRA_FROM_QS_TILE, true)
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            9401,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(contentTitle)
            .setContentText(contentText)
            .setSmallIcon(R.drawable.ic_launcher_monochrome)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(pendingIntent)
            .addAction(0, "Отключить", stopPendingIntent)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun buildNotificationTitle(): String {
        val isActive = state == State.RUNNING || state == State.STARTING
        val titleSuffix = currentRemarkForUi.trim().takeIf { it.isNotBlank() && it != "-" } ?: "VPN"
        return if (isActive) titleSuffix else "VPN"
    }

    private fun buildNotificationText(): String {
        val settings = settingsStore.read()
        val showTraffic = settings.connectionStatsVisible
        val isActive = state == State.RUNNING || state == State.STARTING
        return when {
            !isActive -> "VPN is idle"
            !showTraffic -> "VPN is running"
            else -> {
                val nowMs = SystemClock.elapsedRealtime()
                val rxNow = TrafficStats.getTotalRxBytes().coerceAtLeast(0L)
                val txNow = TrafficStats.getTotalTxBytes().coerceAtLeast(0L)
                val dtMs = (nowMs - lastTrafficTsMs).coerceAtLeast(1L)
                val rxBps = ((rxNow - lastTrafficRxBytes).coerceAtLeast(0L) * 1000L) / dtMs
                val txBps = ((txNow - lastTrafficTxBytes).coerceAtLeast(0L) * 1000L) / dtMs
                lastTrafficRxBytes = rxNow
                lastTrafficTxBytes = txNow
                lastTrafficTsMs = nowMs
                "\u2193 ${formatRate(rxBps)}  \u2191 ${formatRate(txBps)}"
            }
        }
    }

    private fun formatRate(valueBps: Long): String {
        val v = valueBps.coerceAtLeast(0L).toDouble()
        return when {
            v >= 1024.0 * 1024.0 -> String.format(Locale.US, "%.2f MB/s", v / (1024.0 * 1024.0))
            v >= 1024.0 -> String.format(Locale.US, "%.1f KB/s", v / 1024.0)
            else -> "${v.toInt()} B/s"
        }
    }

    private fun logConfigFingerprint(prefix: String) {
        val fp = configRepository.fingerprint()
        logI(
            TAG,
            "CONFIG $prefix path=${fp.path} size=${fp.size} mtime=${fp.lastModified} sha256=${fp.sha256}"
        )
    }

    private fun setState(newState: State, reason: String) {
        val old = state
        state = newState
        logI(TAG, "STATE $old -> $newState ($reason)")
        currentStateForUi = newState.name
        VpnRuntimeStateStore.write(this, newState.name)
        runCatching { updateForegroundNotification() }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            runCatching {
                TileService.requestListeningState(
                    this,
                    ComponentName(this, VpnQuickTileService::class.java)
                )
            }
        }
    }

    private fun logI(tag: String, message: String) {
        AppLog.i(tag, message)
    }

    private fun logW(tag: String, message: String, throwable: Throwable? = null) {
        AppLog.w(tag, message, throwable)
    }

    private fun logE(tag: String, message: String, throwable: Throwable? = null) {
        AppLog.e(tag, message, throwable)
    }

    private fun parseDnsServers(raw: String): List<String> {
        val parsed = raw.split(',', ';', ' ', '\n', '\t')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        return parsed.ifEmpty { listOf("1.1.1.1", "8.8.8.8") }
    }

    private fun applyRoutingMode(builder: Builder, settings: SettingsStore.Settings) {
        val mode = settings.routingMode
        val selectedPackages = settings.selectedApps
            .map { it.trim() }
            .filter { it.isNotEmpty() && it != packageName }
            .distinct()
        when (mode) {
            SettingsStore.ROUTING_MODE_ONLY_SELECTED -> {
                selectedPackages.forEach { pkg ->
                    runCatching { builder.addAllowedApplication(pkg) }
                        .onFailure { logW(TAG, "skip allowed package '$pkg': ${it.message}") }
                }
            }

            SettingsStore.ROUTING_MODE_ALL_EXCEPT_SELECTED -> {
                runCatching { builder.addDisallowedApplication(packageName) }
                    .onFailure { logW(TAG, "addDisallowedApplication(self) failed: ${it.message}") }
                selectedPackages.forEach { pkg ->
                    runCatching { builder.addDisallowedApplication(pkg) }
                        .onFailure { logW(TAG, "skip disallowed package '$pkg': ${it.message}") }
                }
            }

            else -> {
                runCatching { builder.addDisallowedApplication(packageName) }
                    .onFailure { logW(TAG, "addDisallowedApplication(self) failed: ${it.message}") }
            }
        }
    }

    companion object {
        private const val TAG = "ZNetVpnService"
        private const val CHANNEL_ID = "znet_vpn_fg_v3"
        private const val NOTIFICATION_ID = 3001
        private const val LEGACY_NOTIFICATION_STATUS_ID = 3002

        private const val NATIVE_JOIN_TIMEOUT_SEC = 8L
        private const val EXECUTOR_TERMINATION_TIMEOUT_SEC = 2L

        const val ACTION_START = "com.example.v2raylitetest.action.START"
        const val ACTION_STOP = "com.example.v2raylitetest.action.STOP"
        const val ACTION_APPLY_CONFIG_AND_RESTART =
            "com.example.v2raylitetest.action.APPLY_CONFIG_AND_RESTART"
        const val EXTRA_CONFIG_TEXT = "extra_config_text"
        const val EXTRA_REMARK = "extra_remark"
        const val EXTRA_XRAY_SHA256 = "extra_xray_sha256"

        @Volatile
        var currentStateForUi: String = "IDLE"
        @Volatile
        var currentRemarkForUi: String = ""
        @Volatile
        var currentXrayShaForUi: String = ""
    }
}
