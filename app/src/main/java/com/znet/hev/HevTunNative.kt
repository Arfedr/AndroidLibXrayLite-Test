package com.znet.hev

import com.example.v2raylitetest.AppLog

object HevTunNative {
    @Volatile
    private var loaded = false

    @Volatile
    private var loadError: String? = null

    init {
        try {
            System.loadLibrary("hev-tun-jni")
            loaded = true
            AppLog.i("HevTunNative", "HevBridge.load ok")
        } catch (t: Throwable) {
            loaded = false
            loadError = "${t::class.java.simpleName}: ${t.message}"
            AppLog.e("HevTunNative", "HevBridge.load failed", t)
        }
    }

    @JvmStatic
    fun isLoaded(): Boolean = loaded

    @JvmStatic
    fun loadErrorMessage(): String = loadError ?: "none"

    @JvmStatic
    external fun start(cfg: String, tunFd: Int): Int

    @JvmStatic
    external fun stop(): Int

    @JvmStatic
    external fun stats(): String
}
