package com.example.v2raylitetest

import android.util.Log

object HevBridge {
    init {
        try {
            System.loadLibrary("hev-socks5-tunnel")
            System.loadLibrary("hevbridge")
            Log.i("HevBridge", "HevBridge.load ok")
        } catch (t: Throwable) {
            Log.e("HevBridge", "HevBridge.load failed", t)
            throw t
        }
    }

    @JvmStatic
    external fun start(configYaml: String, tunFd: Int): Int

    @JvmStatic
    external fun stop()

}
