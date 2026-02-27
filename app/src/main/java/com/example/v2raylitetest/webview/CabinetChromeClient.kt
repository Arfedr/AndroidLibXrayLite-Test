package com.example.v2raylitetest.webview

import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import com.example.v2raylitetest.AppLog

class CabinetChromeClient : WebChromeClient() {
    override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
        val line = "${consoleMessage.messageLevel()} ${consoleMessage.sourceId()}:${consoleMessage.lineNumber()} ${consoleMessage.message()}"
        AppLog.i(TAG, line)
        return true
    }

    companion object {
        private const val TAG = "CabinetWebView"
    }
}
