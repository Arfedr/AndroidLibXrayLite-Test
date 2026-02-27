package com.example.v2raylitetest.bridge

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.example.v2raylitetest.AppLog
import com.example.v2raylitetest.settings.SettingsStore
import com.example.v2raylitetest.vpn.VpnFacade
import org.json.JSONObject
import java.util.UUID

class CabinetBridge(
    private val webView: WebView,
    private val vpnFacade: VpnFacade,
    private val settingsStore: SettingsStore,
) {

    private val handler = Handler(Looper.getMainLooper())
    private val eventQueue = ArrayDeque<Pair<String, JSONObject>>()
    @Volatile private var webReady = false

    @JavascriptInterface
    fun markReady() {
        webReady = true
        flushQueue()
    }

    @JavascriptInterface
    fun getAppInfo(): String = ok(
        JSONObject().apply {
            put("version", "1.0")
            put("platform", "android")
            put("build", Build.DISPLAY)
            put("device", "${Build.MANUFACTURER} ${Build.MODEL}")
        }
    )

    @JavascriptInterface
    fun getVpnStatus(): String = ok(vpnFacade.getVpnStatusJson())

    @JavascriptInterface
    fun startVpn(payload: String?): String {
        val body = parseJson(payload)
        return ok(vpnFacade.startVpn(body))
    }

    @JavascriptInterface
    fun stopVpn(): String = ok(vpnFacade.stopVpn())

    @JavascriptInterface
    fun getSettings(): String = ok(settingsStore.toJson())

    @JavascriptInterface
    fun setSettings(partial: String?): String {
        val body = parseJson(partial)
        val updated = vpnFacade.setSettings(body ?: JSONObject())
        pushEvent("znet:settings", updated)
        return ok(updated)
    }

    @JavascriptInterface
    fun getProfile(): String = ok(vpnFacade.getProfileJson())

    @JavascriptInterface
    fun getServers(): String = ok(JSONObject().put("items", vpnFacade.getServersJson()))

    @JavascriptInterface
    fun setServer(serverId: String?): String {
        val id = serverId.orEmpty()
        if (id.isBlank()) return error("BAD_REQUEST", "serverId is required")
        val selected = vpnFacade.setServer(id)
        pushEvent("znet:profile", vpnFacade.getProfileJson())
        return ok(selected)
    }

    @JavascriptInterface
    fun addSubscriptionUrl(url: String?): String {
        val v = url.orEmpty().trim()
        if (v.isBlank()) return error("BAD_REQUEST", "url is required")
        val queued = vpnFacade.addSubscriptionUrl(v)
        pushEvent("znet:servers", JSONObject().put("items", vpnFacade.getServersJson()))
        return ok(queued)
    }

    @JavascriptInterface
    fun importSubscription(url: String?): String = addSubscriptionUrl(url)

    fun pushEvent(name: String, detail: JSONObject) {
        if (!webReady) {
            synchronized(eventQueue) {
                eventQueue.addLast(name to detail)
            }
            return
        }
        dispatchEventNow(name, detail)
    }

    private fun flushQueue() {
        val pending = mutableListOf<Pair<String, JSONObject>>()
        synchronized(eventQueue) {
            while (eventQueue.isNotEmpty()) pending += eventQueue.removeFirst()
        }
        pending.forEach { dispatchEventNow(it.first, it.second) }
    }

    private fun dispatchEventNow(name: String, detail: JSONObject) {
        val payload = detail.toString().replace("\\", "\\\\").replace("'", "\\'")
        val js = "window.dispatchEvent(new CustomEvent('${name}', { detail: JSON.parse('${payload}') }));"
        handler.post {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun parseJson(raw: String?): JSONObject? {
        if (raw.isNullOrBlank()) return null
        return runCatching { JSONObject(raw) }
            .onFailure { AppLog.e(TAG, "Invalid JSON payload", it) }
            .getOrNull()
    }

    private fun ok(data: JSONObject): String {
        return JSONObject().apply {
            put("ok", true)
            put("data", data)
            put("request_id", UUID.randomUUID().toString())
        }.toString()
    }

    private fun error(code: String, message: String): String {
        return JSONObject().apply {
            put("ok", false)
            put("error", JSONObject().put("code", code).put("message", message))
            put("request_id", UUID.randomUUID().toString())
        }.toString()
    }

    companion object {
        private const val TAG = "CabinetBridge"
    }
}
