package com.example.v2raylitetest

import libv2ray.CoreCallbackHandler

class V2rayCallback(
    private val logSink: (String) -> Unit
) : CoreCallbackHandler {

    override fun startup(): Long {
        logSink("startup")
        return 0L
    }

    override fun shutdown(): Long {
        logSink("shutdown")
        return 0L
    }

    override fun onEmitStatus(code: Long, msg: String): Long {
        logSink("code=$code msg=$msg")
        return 0L
    }
}
