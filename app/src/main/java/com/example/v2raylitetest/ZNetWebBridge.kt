package com.example.v2raylitetest

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.webkit.JavascriptInterface
import com.example.v2raylitetest.settings.SettingsStore
import com.example.v2raylitetest.vpn.VpnFacade
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

class ZNetWebBridge(
    private val context: Context,
    private val vpnFacade: VpnFacade,
    private val settingsStore: SettingsStore,
    private val onOpenUrl: (String) -> Boolean,
    private val onToast: (String) -> Unit,
    private val onBridgeLog: (level: String, message: String) -> Unit,
) {

    @JavascriptInterface
    fun request(json: String): String {
        if (json.length > MAX_REQUEST_CHARS) {
            onBridgeLog("w", "Rejected oversized request: ${json.length} chars")
            return error(id = null, method = null, code = "PAYLOAD_TOO_LARGE", message = "Request is too large")
        }

        val root = runCatching { JSONObject(json) }.getOrElse {
            onBridgeLog("e", "Invalid request JSON: ${it.message}")
            return error(id = null, method = null, code = "BAD_REQUEST", message = "Invalid JSON")
        }

        val id = root.optString("id").ifBlank { UUID.randomUUID().toString() }
        val method = root.optString("method")
        val params = root.optJSONObject("params") ?: JSONObject()

        if (method.isBlank()) {
            return error(id, method, "BAD_REQUEST", "method is required")
        }
        if (!allowedMethods.contains(method)) {
            onBridgeLog("w", "Blocked method: $method")
            return error(id, method, "METHOD_NOT_ALLOWED", "method is not allowed")
        }

        return runCatching {
            when (method) {
                "app.ping" -> ok(id, method, JSONObject().put("pong", true).put("platform", "android"))
                "profile.get" -> ok(id, method, vpnFacade.getProfileJson())
                "subscription.get" -> ok(id, method, JSONObject().put("items", JSONArray()))
                "apps.list" -> ok(
                    id,
                    method,
                    JSONObject().put("items", vpnFacade.getServersJson())
                )
                "apps.select" -> {
                    val appId = params.optString("appId").ifBlank { params.optString("serverId") }
                    if (appId.isBlank()) return@runCatching error(id, method, "BAD_REQUEST", "appId is required")
                    ok(id, method, vpnFacade.setServer(appId))
                }
                "toast.show" -> {
                    val text = params.optString("text").ifBlank { "Action sent" }
                    onToast(text)
                    ok(id, method, JSONObject().put("shown", true))
                }
                "open.url" -> {
                    val url = params.optString("url")
                    if (url.isBlank()) return@runCatching error(id, method, "BAD_REQUEST", "url is required")
                    ok(id, method, JSONObject().put("opened", onOpenUrl(url)))
                }
                "clipboard.copy" -> {
                    val text = params.optString("text")
                    if (text.isBlank()) return@runCatching error(id, method, "BAD_REQUEST", "text is required")
                    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    clipboard.setPrimaryClip(ClipData.newPlainText("znet", text))
                    ok(id, method, JSONObject().put("copied", true))
                }
                "vpn.status.get", "service.status" -> ok(id, method, vpnFacade.getVpnStatusJson())
                "vpn.start", "service.start" -> ok(id, method, vpnFacade.startVpn(params))
                "vpn.stop", "service.stop" -> ok(id, method, vpnFacade.stopVpn())
                "service.config.get" -> ok(id, method, settingsStore.toJson())
                "service.config.set" -> {
                    val body = params.optJSONObject("config") ?: params
                    ok(id, method, vpnFacade.setSettings(body))
                }
                "service.routing.get" -> {
                    val s = settingsStore.read()
                    ok(
                        id, method, JSONObject()
                            .put("mode", s.routingMode)
                            .put("domains", JSONArray(s.routingRules))
                            .put("apps", JSONArray(s.selectedApps))
                    )
                }
                "service.routing.set" -> {
                    val body = params.optJSONObject("config") ?: params
                    ok(id, method, vpnFacade.setSettings(body))
                }
                "service.apps.list" -> ok(
                    id,
                    method,
                    JSONObject().put("items", vpnFacade.getInstalledAppsJson())
                )
                "service.logs.get" -> {
                    val limit = params.optInt("limit", 300)
                    ok(id, method, vpnFacade.getServiceLogsJson(limit))
                }
                "service.traffic.get" -> ok(id, method, vpnFacade.getTrafficStatsJson())
                "service.timeout.get" -> ok(id, method, JSONObject().put("seconds", 0))
                "service.timeout.set" -> ok(id, method, JSONObject().put("applied", false))
                else -> error(id, method, "METHOD_NOT_ALLOWED", "method is not allowed")
            }
        }.getOrElse { throwable ->
            onBridgeLog("e", "request($method) failed: ${throwable.message}")
            error(id, method, "INTERNAL_ERROR", throwable.message ?: "Internal error")
        }
    }

    private fun ok(id: String, method: String, data: JSONObject): String {
        return JSONObject()
            .put("ok", true)
            .put("id", id)
            .put("method", method)
            .put("data", data)
            .toString()
    }

    private fun error(id: String?, method: String?, code: String, message: String): String {
        return JSONObject()
            .put("ok", false)
            .put("id", id ?: JSONObject.NULL)
            .put("method", method ?: JSONObject.NULL)
            .put("error", JSONObject().put("code", code).put("message", message))
            .toString()
    }

    companion object {
        private const val MAX_REQUEST_CHARS = 32_768

        private val allowedMethods = setOf(
            "app.ping",
            "profile.get",
            "subscription.get",
            "apps.list",
            "apps.select",
            "toast.show",
            "open.url",
            "clipboard.copy",
            "vpn.status.get",
            "vpn.start",
            "vpn.stop",
            "service.status",
            "service.start",
            "service.stop",
            "service.config.get",
            "service.config.set",
            "service.routing.get",
            "service.routing.set",
            "service.apps.list",
            "service.logs.get",
            "service.traffic.get",
            "service.timeout.get",
            "service.timeout.set",
        )
    }
}
