package com.example.v2raylitetest

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.util.Log
import androidx.core.app.NotificationCompat
import java.net.InetSocketAddress
import java.net.Socket

class MyVpnService : VpnService() {

    private var tunPfd: ParcelFileDescriptor? = null
    private var hevThread: Thread? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.i(TAG, "onStartCommand() called")
        startAsForeground()

        if (tunPfd != null && hevThread?.isAlive == true) {
            Log.i(TAG, "VPN already running")
            return START_STICKY
        }

        try {
            val builder = Builder()
                .setSession("V2rayLiteTest")
                .setMtu(1500)
                .addAddress("198.18.0.1", 32)
                .addRoute("0.0.0.0", 0)
                .addDnsServer("1.1.1.1")
                .addDnsServer("8.8.8.8")

            try {
                builder.addAddress("fc00::1", 128)
                builder.addRoute("::", 0)
            } catch (_: Throwable) {
            }

            try {
                builder.addDisallowedApplication(packageName)
            } catch (t: Throwable) {
                Log.w(TAG, "addDisallowedApplication failed", t)
            }

            tunPfd = builder.establish()
            val pfd = tunPfd
            if (pfd == null) {
                Log.e(TAG, "VPN establish failed: tun is null")
                stopVpnAndSelf()
                return START_NOT_STICKY
            }

            val tunFd = pfd.fd
            Log.i(TAG, "VPN established ok, tun fd=$tunFd")

            if (!waitForSocksPort("127.0.0.1", 10808, 400, 10, 200)) {
                Log.w(TAG, "SOCKS 127.0.0.1:10808 not ready before hev start")
            }

            val configYaml = buildHevConfigYaml()
            Log.i(TAG, "start hev thread")
            hevThread = Thread({
                try {
                    val result = HevBridge.start(configYaml, tunFd)
                    Log.i(TAG, "HevBridge.start finished with code=$result")
                } catch (t: Throwable) {
                    Log.e(TAG, "HevBridge.start failed", t)
                }
            }, "hev-socks5-tunnel-main").apply { isDaemon = true }
            hevThread?.start()
        } catch (t: Throwable) {
            Log.e(TAG, "onStartCommand error", t)
            stopVpnAndSelf()
        }

        return START_STICKY
    }

    override fun onDestroy() {
        stopVpnAndSelf()
        super.onDestroy()
    }

    override fun onRevoke() {
        Log.i(TAG, "VPN revoked by system")
        stopVpnAndSelf()
        super.onRevoke()
    }

    private fun startAsForeground() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "VPN",
                NotificationManager.IMPORTANCE_LOW
            )
            manager.createNotificationChannel(channel)
        }

        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("V2rayLiteTest VPN")
            .setContentText("VPN is running")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setOngoing(true)
            .build()

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun buildHevConfigYaml(): String {
        return """
            tunnel:
              name: tun0
              mtu: 1500
              ipv4: 198.18.0.1
              ipv6: 'fc00::1'
            socks5:
              address: 127.0.0.1
              port: 10808
              udp: 'udp'
            misc:
              log-level: debug
              log-file: stderr
        """.trimIndent()
    }

    private fun stopVpnAndSelf() {
        Log.i(TAG, "stop called")
        try {
            HevBridge.stop()
        } catch (t: Throwable) {
            Log.e(TAG, "HevBridge.stop failed", t)
        }

        try {
            tunPfd?.close()
        } catch (t: Throwable) {
            Log.e(TAG, "failed to close tun fd", t)
        } finally {
            tunPfd = null
        }

        hevThread = null

        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (_: Throwable) {
        }
        stopSelf()
    }

    private fun waitForSocksPort(
        host: String,
        port: Int,
        timeoutMs: Int,
        attempts: Int,
        delayMs: Long
    ): Boolean {
        repeat(attempts) { attempt ->
            if (tryConnect(host, port, timeoutMs)) {
                return true
            }
            if (attempt < attempts - 1) {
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
            Socket().use { socket ->
                socket.connect(InetSocketAddress(host, port), timeoutMs)
                true
            }
        } catch (_: Throwable) {
            false
        }
    }

    companion object {
        private const val TAG = "MyVpnService"
        private const val CHANNEL_ID = "vpn"
        private const val NOTIFICATION_ID = 2001
    }
}
