package com.example.v2raylitetest

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.webkit.JavascriptInterface
import com.example.v2raylitetest.settings.SettingsStore
import com.example.v2raylitetest.vpn.VpnFacade
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.UUID

class ZNetWebBridge(
    private val context: Context,
    private val vpnFacade: VpnFacade,
    private val settingsStore: SettingsStore,
    private val backendApi: BackendApiRepository,
    private val onOpenUrl: (String) -> Boolean,
    private val onToast: (String) -> Unit,
    private val onBridgeLog: (level: String, message: String) -> Unit,
    private val onEmitEvent: (JSONObject) -> Unit,
    private val onAppReady: (JSONObject) -> Unit = {},
    private val onAppStartupError: (String) -> Unit = {},
) {

    @JavascriptInterface
    fun onAppReady(json: String?) {
        val payload = runCatching {
            if (json.isNullOrBlank()) JSONObject() else JSONObject(json)
        }.getOrDefault(JSONObject())
        onAppReady(payload)
    }

    @JavascriptInterface
    fun onAppStartupError(message: String?) {
        val safeMessage = message.orEmpty().trim().ifBlank { "Application startup failed" }
        onBridgeLog("e", "onAppStartupError: $safeMessage")
        onAppStartupError(safeMessage)
    }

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
                "vpn.settings.get" -> ok(id, method, settingsStore.toJson())
                "service.config.set" -> {
                    val body = params.optJSONObject("config") ?: params
                    ok(id, method, vpnFacade.setSettings(body))
                }
                "vpn.settings.set" -> {
                    val body = params.optJSONObject("settings") ?: params
                    val updated = vpnFacade.setSettings(body)
                    onEmitEvent(
                        JSONObject()
                            .put("type", "settingsChanged")
                            .put("payload", JSONObject().put("settings", updated))
                    )
                    ok(id, method, updated)
                }
                "device.operator.get" -> {
                    val info = DeviceOperatorResolver.resolve(context)
                    ok(
                        id,
                        method,
                        JSONObject()
                            .put("operatorName", info.rawName)
                            .put("operatorCode", info.normalizedCode)
                    )
                }
                "subscription.get", "profile.sync" -> {
                    val payload = loadSubscriptionPayload()
                    if (method == "profile.sync") {
                        onEmitEvent(
                            JSONObject()
                                .put("type", "subscriptionUpdated")
                                .put("payload", payload)
                        )
                    }
                    ok(id, method, payload)
                }
                "payment.create" -> {
                    val plan = params.optString("plan").ifBlank { params.optString("period").ifBlank { "1" } }
                    val source = params.optString("source").ifBlank { "app" }
                    val returnUrl = params.optString("returnUrl").ifBlank { "znet://payment/success" }
                    val response = backendApi.createPaymentOrNull(plan = plan, returnUrl = returnUrl, source = source)
                    val paymentUrl = pickFirstString(
                        response?.optString("paymentUrl"),
                        response?.optString("url"),
                        response?.optString("redirectUrl"),
                        response?.optString("payUrl"),
                        response?.optJSONObject("data")?.optString("url"),
                    )
                    val opened = if (paymentUrl.isNotBlank()) onOpenUrl(paymentUrl) else false
                    ok(
                        id,
                        method,
                        JSONObject()
                            .put("paymentUrl", paymentUrl)
                            .put("opened", opened)
                            .put("plan", plan)
                    )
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

    private fun loadSubscriptionPayload(): JSONObject {
        val operator = DeviceOperatorResolver.resolve(context)
        val profile = vpnFacade.getProfileJson()
        val remote = backendApi.fetchBootstrapOrNull(operator.rawName)
            ?: backendApi.fetchProfileOrNull()

        val subscriptionUrl = pickFirstString(
            remote?.optString("subscriptionUrl"),
            remote?.optString("subscription_url"),
            remote?.optString("subscriptionLink"),
            remote?.optString("subscription_link"),
            remote?.optString("link"),
            remote?.optJSONObject("data")?.optString("subscriptionUrl"),
            remote?.optJSONObject("data")?.optString("subscription_url"),
            remote?.optJSONObject("data")?.optString("subscriptionLink"),
            remote?.optJSONObject("data")?.optString("subscription_link"),
            remote?.optJSONObject("payload")?.optString("subscriptionUrl"),
            remote?.optJSONObject("payload")?.optString("subscription_url"),
            remote?.optJSONObject("payload")?.optString("subscriptionLink"),
            remote?.optJSONObject("payload")?.optString("subscription_link"),
            remote?.optJSONObject("profile")?.optString("subscriptionUrl"),
            remote?.optJSONObject("profile")?.optString("subscription_link"),
            remote?.optJSONObject("data")?.optJSONObject("profile")?.optString("subscriptionUrl"),
            remote?.optJSONObject("data")?.optJSONObject("profile")?.optString("subscription_link"),
        )
        val subscriptionText = pickFirstString(
            remote?.optString("subscriptionText"),
            remote?.optString("subscription_text"),
            remote?.optJSONObject("data")?.optString("subscriptionText"),
            remote?.optJSONObject("data")?.optString("subscription_text"),
            remote?.optJSONObject("payload")?.optString("subscriptionText"),
            remote?.optJSONObject("payload")?.optString("subscription_text"),
        )

        if (subscriptionUrl.isNotBlank()) {
            val currentUrl = vpnFacade.getCurrentSubscriptionUrl()
            if (currentUrl != subscriptionUrl) {
                vpnFacade.importSubscriptionSync(subscriptionUrl)
            } else {
                vpnFacade.refreshSubscriptionIfDue()
            }
        } else if (subscriptionText.contains("vless://", ignoreCase = true)) {
            vpnFacade.importSubscriptionTextSync(subscriptionText, "subscription:inline")
        }

        val meta = vpnFacade.getSubscriptionMetaJson()
        val cachedUserLogin = backendApi.getCachedUserLogin()
        val cachedUserName = backendApi.getCachedUserName()
        val cachedUserAvatarUrl = backendApi.getCachedUserAvatarUrl()

        val profileData = pickProfileObject(remote)
            ?: profile
        val profileName = pickFirstString(
            profileData.optString("name"),
            profileData.optString("displayName"),
            profileData.optString("display_name"),
            profileData.optString("fullName"),
            profileData.optString("full_name"),
            remote?.optString("name"),
            remote?.optString("displayName"),
            remote?.optString("display_name"),
            remote?.optJSONObject("data")?.optString("name"),
            remote?.optJSONObject("data")?.optString("displayName"),
            remote?.optJSONObject("data")?.optString("display_name"),
            remote?.optJSONObject("payload")?.optString("name"),
            remote?.optJSONObject("payload")?.optString("displayName"),
            remote?.optJSONObject("payload")?.optString("display_name"),
            cachedUserName,
            profileData.optString("login"),
            cachedUserLogin,
            meta.optString("profileTitle"),
        )
        val avatarUrl = pickFirstString(
            profileData.optString("avatarUrl"),
            profileData.optString("avatar_url"),
            profileData.optString("avatar"),
            profileData.optString("photoUrl"),
            profileData.optString("photo_url"),
            profileData.optString("photo"),
            remote?.optString("avatarUrl"),
            remote?.optString("avatar_url"),
            remote?.optString("avatar"),
            remote?.optString("photoUrl"),
            remote?.optString("photo_url"),
            remote?.optString("photo"),
            remote?.optJSONObject("data")?.optString("avatarUrl"),
            remote?.optJSONObject("data")?.optString("avatar_url"),
            remote?.optJSONObject("data")?.optString("avatar"),
            remote?.optJSONObject("data")?.optString("photoUrl"),
            remote?.optJSONObject("data")?.optString("photo_url"),
            remote?.optJSONObject("data")?.optString("photo"),
            remote?.optJSONObject("payload")?.optString("avatarUrl"),
            remote?.optJSONObject("payload")?.optString("avatar_url"),
            remote?.optJSONObject("payload")?.optString("avatar"),
            remote?.optJSONObject("payload")?.optString("photoUrl"),
            remote?.optJSONObject("payload")?.optString("photo_url"),
            remote?.optJSONObject("payload")?.optString("photo"),
            cachedUserAvatarUrl,
        )
        if (profileData.optString("login").isBlank()) {
            profileData.put("login", pickFirstString(cachedUserLogin, meta.optString("profileTitle"), "user"))
        }
        if (profileName.isNotBlank()) {
            profileData.put("name", profileName)
        }
        if (avatarUrl.isNotBlank()) {
            profileData.put("avatarUrl", avatarUrl)
        }
        if (profileData.optString("status").isBlank()) {
            profileData.put("status", meta.optString("status"))
        }

        val status = pickFirstString(
            remote?.optString("status"),
            remote?.optJSONObject("data")?.optString("status"),
            remote?.optJSONObject("payload")?.optString("status"),
            profileData.optString("status"),
            profile.optString("status"),
        )
        val premium = BackendApiRepository.isPremiumStatus(status)
        val importedServers = vpnFacade.getServersForSubscriptionBridgeJson()
        val servers = extractServers(remote).takeIf { it.length() > 0 } ?: importedServers
        val effectiveSubscriptionUrl = pickFirstString(subscriptionUrl, meta.optString("subscriptionUrl"))
        val subscriptionUrlEncoded = if (effectiveSubscriptionUrl.isBlank()) {
            ""
        } else {
            URLEncoder.encode(effectiveSubscriptionUrl, StandardCharsets.UTF_8.name())
        }

        return JSONObject()
            .put("ok", true)
            .put("profile", profileData)
            .put("status", status)
            .put("operatorName", operator.rawName)
            .put("operatorCode", operator.normalizedCode)
            .put("servers", servers)
            .put("subscriptionUrl", effectiveSubscriptionUrl)
            .put("subscriptionUrlEncoded", subscriptionUrlEncoded)
            .put("supportUrl", meta.optString("supportUrl"))
            .put("announce", meta.optString("announce"))
            .put("announceUrl", meta.optString("announceUrl"))
            .put("profileWebPageUrl", meta.optString("profileWebPageUrl"))
            .put(
                "subscription",
                JSONObject()
                    .put("mode", if (premium) "paid" else "free")
                    .put("status", status)
            )
    }

    private fun extractServers(root: JSONObject?): JSONArray {
        if (root == null) return JSONArray()
        return when {
            root.optJSONArray("servers") != null -> root.optJSONArray("servers") ?: JSONArray()
            root.optJSONObject("data")?.optJSONArray("servers") != null -> root.optJSONObject("data")?.optJSONArray("servers") ?: JSONArray()
            root.optJSONObject("payload")?.optJSONArray("servers") != null -> root.optJSONObject("payload")?.optJSONArray("servers") ?: JSONArray()
            else -> JSONArray()
        }
    }

    private fun pickProfileObject(root: JSONObject?): JSONObject? {
        if (root == null) return null
        return when {
            root.optJSONObject("profile") != null -> root.optJSONObject("profile")
            root.optJSONObject("data")?.optJSONObject("profile") != null -> root.optJSONObject("data")?.optJSONObject("profile")
            root.optJSONObject("payload")?.optJSONObject("profile") != null -> root.optJSONObject("payload")?.optJSONObject("profile")
            else -> null
        }
    }

    private fun pickFirstString(vararg values: String?): String {
        values.forEach { raw ->
            val v = raw.orEmpty().trim()
            if (v.isNotBlank()) return v
        }
        return ""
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
            "vpn.settings.get",
            "vpn.settings.set",
            "service.routing.get",
            "service.routing.set",
            "service.apps.list",
            "service.logs.get",
            "service.traffic.get",
            "service.timeout.get",
            "service.timeout.set",
            "device.operator.get",
            "subscription.get",
            "profile.sync",
            "payment.create",
        )
    }
}
