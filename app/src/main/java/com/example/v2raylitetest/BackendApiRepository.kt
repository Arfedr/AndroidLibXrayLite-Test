package com.example.v2raylitetest

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask

class BackendApiRepository(
    private val context: Context,
) {

    private val prefs = context.getSharedPreferences("znet_backend_api", Context.MODE_PRIVATE)
    private val networkExecutor = Executors.newSingleThreadExecutor()

    data class Endpoints(
        val baseUrl: String,
        val usersCreatePath: String,
        val usersLinkTemplate: String,
        val paymentCreatePath: String,
    )

    private data class UserLinkPayload(
        val connLink: String,
        val profileName: String,
        val avatarUrl: String,
        val status: String,
    )

    fun endpoints(): Endpoints {
        return Endpoints(
            baseUrl = prefs.getString(KEY_BASE_URL, DEFAULT_BASE_URL).orEmpty().trimEnd('/'),
            usersCreatePath = prefs.getString(KEY_USERS_CREATE_PATH, DEFAULT_USERS_CREATE_PATH).orEmpty(),
            usersLinkTemplate = prefs.getString(KEY_USERS_LINK_TEMPLATE, DEFAULT_USERS_LINK_TEMPLATE).orEmpty(),
            paymentCreatePath = prefs.getString(KEY_PAYMENT_CREATE_PATH, DEFAULT_PAYMENT_CREATE_PATH).orEmpty(),
        )
    }

    fun loadProfileAndServersFallback(vpnServers: JSONArray, selectedProfile: JSONObject): JSONObject {
        val profileStatus = selectedProfile.optString("status", "inactive")
        return JSONObject()
            .put("ok", true)
            .put("profile", selectedProfile)
            .put("status", profileStatus)
            .put("servers", vpnServers)
            .put("subscription", JSONObject().put("mode", if (isPremiumStatus(profileStatus)) "paid" else "free"))
            .put("_source", "fallback-local")
    }

    fun fetchBootstrapOrNull(deviceOperator: String): JSONObject? {
        val user = ensureMobileUserOrNull() ?: return null
        val userData = user.optJSONObject("data") ?: JSONObject()
        val userId = userData.optLong("user_id", -1L)
        val login = userData.optString("login").ifBlank { "anonymous" }
        val displayName = pickFirstString(
            userData.optString("name"),
            userData.optString("display_name"),
            userData.optString("full_name"),
            prefs.getString(KEY_USER_NAME, ""),
            login,
        )
        val avatarUrl = pickFirstString(
            userData.optString("avatar"),
            userData.optString("avatar_url"),
            userData.optString("photo"),
            userData.optString("photo_url"),
            prefs.getString(KEY_USER_AVATAR_URL, ""),
        )
        val vpnUuid = userData.optString("vpn_uuid")

        var connLink = pickFirstString(
            userData.optString("conn_link"),
            userData.optString("link"),
            userData.optString("subscription_url"),
        )

        var linkPayload: UserLinkPayload? = null
        if (connLink.isBlank() && userId > 0L) {
            linkPayload = fetchUserLinkPayloadById(userId)
            connLink = linkPayload?.connLink.orEmpty()
        }
        if (connLink.isBlank() && vpnUuid.isNotBlank()) {
            connLink = "${DEFAULT_SUBSCRIPTION_LINK_PREFIX}${vpnUuid.trim()}"
        }
        if (connLink.isBlank()) {
            Log.w(TAG, "fetchBootstrapOrNull: conn_link is empty for userId=$userId")
            return null
        }

        val status = pickFirstString(
            linkPayload?.status,
            userData.optString("status"),
            prefs.getString(KEY_PROFILE_STATUS, "inactive")
        ).ifBlank { "inactive" }
        val effectiveName = pickFirstString(
            linkPayload?.profileName,
            displayName,
            login,
        )
        val effectiveAvatarUrl = pickFirstString(
            linkPayload?.avatarUrl,
            avatarUrl,
        )

        return JSONObject()
            .put("ok", true)
            .put(
                "profile",
                JSONObject()
                    .put("login", login)
                    .put("name", effectiveName)
                    .put("avatarUrl", effectiveAvatarUrl)
                    .put("status", status)
            )
            .put("status", status)
            .put("operatorName", deviceOperator)
            .put("subscriptionUrl", connLink)
            .put(
                "data",
                JSONObject().put(
                    "profile",
                    JSONObject()
                        .put("login", login)
                        .put("name", effectiveName)
                        .put("avatarUrl", effectiveAvatarUrl)
                        .put("status", status)
                )
            )
    }

    fun fetchProfileOrNull(): JSONObject? {
        val login = prefs.getString(KEY_USER_LOGIN, "").orEmpty()
        val displayName = prefs.getString(KEY_USER_NAME, "").orEmpty()
        val avatarUrl = prefs.getString(KEY_USER_AVATAR_URL, "").orEmpty()
        val status = prefs.getString(KEY_PROFILE_STATUS, "inactive").orEmpty().ifBlank { "inactive" }
        if (login.isBlank()) return null
        return JSONObject()
            .put("ok", true)
            .put(
                "profile",
                JSONObject()
                    .put("login", login)
                    .put("name", if (displayName.isBlank()) login else displayName)
                    .put("avatarUrl", avatarUrl)
                    .put("status", status)
            )
            .put("status", status)
    }

    fun getCachedUserLogin(): String {
        return prefs.getString(KEY_USER_LOGIN, "").orEmpty().trim()
    }

    fun getCachedUserName(): String {
        return prefs.getString(KEY_USER_NAME, "").orEmpty().trim()
    }

    fun getCachedUserAvatarUrl(): String {
        return prefs.getString(KEY_USER_AVATAR_URL, "").orEmpty().trim()
    }

    fun createPaymentOrNull(plan: String, returnUrl: String, source: String): JSONObject? {
        val user = ensureMobileUserOrNull() ?: return null
        val userData = user.optJSONObject("data") ?: return null
        val userId = userData.optLong("user_id", -1L)
        if (userId <= 0L) return null

        val ep = endpoints()
        val url = buildUrl(ep.baseUrl, ep.paymentCreatePath)
        if (url.isBlank()) {
            Log.w(TAG, "createPaymentOrNull skipped: payment endpoint is blank")
            return null
        }

        val payload = JSONObject()
            .put("user_id", userId)
            .put("device_id", deviceId())
            .put("plan", normalizePlan(plan))

        val response = requestRaw(url = url, method = "POST", body = payload, apiKey = apiKey())
        val root = parseJsonObject(response?.text.orEmpty()) ?: return null
        if (!root.optBoolean("ok", false)) {
            Log.w(TAG, "createPaymentOrNull failed: ok=false error=${root.optString("error")}")
            return null
        }

        val data = root.optJSONObject("data") ?: JSONObject()
        val confirmationUrl = pickFirstString(
            data.optString("confirmation_url"),
            data.optString("confirmationUrl"),
            data.optString("payment_url"),
            data.optString("url"),
        )
        if (confirmationUrl.isBlank()) return null

        // Keep minimal compatibility aliases for existing bridge mapper.
        return JSONObject()
            .put("ok", true)
            .put("paymentUrl", confirmationUrl)
            .put("url", confirmationUrl)
            .put("redirectUrl", confirmationUrl)
            .put("data", data)
            .put("_meta", JSONObject().put("returnUrl", returnUrl).put("source", source))
    }

    private fun ensureMobileUserOrNull(): JSONObject? {
        val ep = endpoints()
        val url = buildUrl(ep.baseUrl, ep.usersCreatePath)
        if (url.isBlank()) {
            Log.w(TAG, "ensureMobileUserOrNull skipped: users/create endpoint is blank")
            return null
        }

        val payload = JSONObject()
            .put("device_id", deviceId())
        val response = requestRaw(url = url, method = "POST", body = payload, apiKey = apiKey())
        val root = parseJsonObject(response?.text.orEmpty()) ?: return null
        if (!root.optBoolean("ok", false)) {
            Log.w(TAG, "ensureMobileUserOrNull failed: ok=false error=${root.optString("error")}")
            return null
        }
        val data = root.optJSONObject("data") ?: return null

        val userId = data.optLong("user_id", -1L)
        if (userId > 0L) prefs.edit().putLong(KEY_USER_ID, userId).apply()
        val login = data.optString("login")
        if (login.isNotBlank()) prefs.edit().putString(KEY_USER_LOGIN, login).apply()
        val displayName = pickFirstString(
            data.optString("name"),
            data.optString("display_name"),
            data.optString("full_name"),
            login,
        )
        if (displayName.isNotBlank()) prefs.edit().putString(KEY_USER_NAME, displayName).apply()
        val avatarUrl = pickFirstString(
            data.optString("avatar"),
            data.optString("avatar_url"),
            data.optString("photo"),
            data.optString("photo_url"),
        )
        if (avatarUrl.isNotBlank()) prefs.edit().putString(KEY_USER_AVATAR_URL, avatarUrl).apply()
        val vpnUuid = data.optString("vpn_uuid")
        if (vpnUuid.isNotBlank()) prefs.edit().putString(KEY_VPN_UUID, vpnUuid).apply()
        val status = data.optString("status")
        if (status.isNotBlank()) prefs.edit().putString(KEY_PROFILE_STATUS, status).apply()

        return root
    }

    private fun fetchUserLinkPayloadById(userId: Long): UserLinkPayload? {
        val ep = endpoints()
        val template = ep.usersLinkTemplate.trim()
        if (template.isBlank()) return null
        val path = template
            .replace("{user_id}", userId.toString())
            .replace(":user_id", userId.toString())
        val url = buildUrl(ep.baseUrl, path)
        if (url.isBlank()) return null

        val response = requestRaw(url = url, method = "GET", body = null, apiKey = apiKey())
        val root = parseJsonObject(response?.text.orEmpty()) ?: return null
        if (!root.optBoolean("ok", false)) return null
        val connLink = pickFirstString(
            root.optJSONObject("data")?.optString("conn_link"),
            root.optJSONObject("data")?.optString("link"),
            root.optString("conn_link"),
            root.optString("link"),
        )
        if (connLink.isBlank()) return null

        val data = root.optJSONObject("data")
        val profile = data?.optJSONObject("profile")
        val name = pickFirstString(
            profile?.optString("name"),
            profile?.optString("display_name"),
            profile?.optString("displayName"),
            data?.optString("name"),
            data?.optString("display_name"),
            data?.optString("displayName"),
        )
        val avatarUrl = pickFirstString(
            profile?.optString("avatarUrl"),
            profile?.optString("avatar_url"),
            profile?.optString("avatar"),
            profile?.optString("photoUrl"),
            profile?.optString("photo_url"),
            profile?.optString("photo"),
            data?.optString("avatarUrl"),
            data?.optString("avatar_url"),
            data?.optString("avatar"),
            data?.optString("photoUrl"),
            data?.optString("photo_url"),
            data?.optString("photo"),
        )
        val status = pickFirstString(
            profile?.optString("status"),
            data?.optString("status"),
            root.optString("status"),
        )
        if (name.isNotBlank()) prefs.edit().putString(KEY_USER_NAME, name).apply()
        if (avatarUrl.isNotBlank()) prefs.edit().putString(KEY_USER_AVATAR_URL, avatarUrl).apply()
        if (status.isNotBlank()) prefs.edit().putString(KEY_PROFILE_STATUS, status).apply()
        return UserLinkPayload(
            connLink = connLink,
            profileName = name,
            avatarUrl = avatarUrl,
            status = status,
        )
    }

    private data class RawResponse(
        val statusCode: Int,
        val text: String,
        val contentType: String?,
    )

    private fun requestRaw(url: String, method: String, body: JSONObject?, apiKey: String): RawResponse? {
        val work = Callable<RawResponse?> {
            runCatching {
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 12000
                    readTimeout = 15000
                    useCaches = false
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    if (apiKey.isNotBlank()) {
                        setRequestProperty("X-API-Key", apiKey)
                    }
                    if (body != null) doOutput = true
                }

                if (body != null) {
                    OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use { writer ->
                        writer.write(body.toString())
                    }
                }

                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }.orEmpty()
                val contentType = conn.contentType
                conn.disconnect()

                if (text.isBlank()) return@runCatching null
                RawResponse(statusCode = code, text = text, contentType = contentType)
            }.onFailure {
                Log.w(TAG, "requestRaw failed method=$method url=$url reason=${it.javaClass.simpleName}:${it.message}")
            }.getOrNull()
        }

        return if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            val task = FutureTask(work)
            networkExecutor.execute(task)
            runCatching { task.get() }.getOrNull()
        } else {
            work.call()
        }
    }

    private fun parseJsonObject(text: String): JSONObject? {
        val trimmed = text.trim()
        if (trimmed.isBlank() || !trimmed.startsWith("{")) return null
        return runCatching { JSONObject(trimmed) }.getOrNull()
    }

    private fun buildUrl(baseUrl: String, pathOrUrl: String): String {
        val value = pathOrUrl.trim()
        if (value.isBlank()) return ""
        if (value.startsWith("https://", ignoreCase = true) || value.startsWith("http://", ignoreCase = true)) {
            return value
        }
        val base = baseUrl.trim().trimEnd('/')
        if (base.isBlank()) return ""
        val path = if (value.startsWith("/")) value else "/$value"
        return base + path
    }

    private fun installationId(): String {
        val current = prefs.getString(KEY_INSTALLATION_ID, null).orEmpty().trim()
        if (current.isNotBlank()) return current
        val created = UUID.randomUUID().toString()
        prefs.edit().putString(KEY_INSTALLATION_ID, created).apply()
        return created
    }

    private fun deviceId(): String {
        val existing = prefs.getString(KEY_DEVICE_ID, null).orEmpty().trim()
        if (existing.isNotBlank()) return existing
        val normalized = installationId().replace("-", "").lowercase()
        val value = "android_${normalized.take(24)}"
        prefs.edit().putString(KEY_DEVICE_ID, value).apply()
        return value
    }

    private fun normalizePlan(plan: String): String {
        return when (plan.trim().lowercase()) {
            "1", "3", "6", "12", "trial" -> plan.trim().lowercase()
            else -> "1"
        }
    }

    private fun apiKey(): String {
        return prefs.getString(KEY_API_KEY, DEFAULT_MOBILE_API_KEY).orEmpty().trim()
    }

    private fun pickFirstString(vararg values: String?): String {
        values.forEach { raw ->
            val value = raw.orEmpty().trim()
            if (value.isNotBlank()) return value
        }
        return ""
    }

    companion object {
        private const val TAG = "ZNET_BACKEND_API"
        private const val KEY_BASE_URL = "base_url"
        private const val KEY_USERS_CREATE_PATH = "users_create_path"
        private const val KEY_USERS_LINK_TEMPLATE = "users_link_template"
        private const val KEY_PAYMENT_CREATE_PATH = "payment_create_path"
        private const val KEY_API_KEY = "mobile_api_key"
        private const val KEY_INSTALLATION_ID = "installation_id"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_USER_LOGIN = "user_login"
        private const val KEY_USER_NAME = "user_name"
        private const val KEY_USER_AVATAR_URL = "user_avatar_url"
        private const val KEY_VPN_UUID = "vpn_uuid"
        private const val KEY_PROFILE_STATUS = "profile_status"

        private const val DEFAULT_BASE_URL = "https://cdn.zvo-net.ru"
        private const val DEFAULT_USERS_CREATE_PATH = "/api/mobile/users/create"
        private const val DEFAULT_USERS_LINK_TEMPLATE = "/api/mobile/users/{user_id}/link"
        private const val DEFAULT_PAYMENT_CREATE_PATH = "/api/mobile/payments/create"
        private const val DEFAULT_SUBSCRIPTION_LINK_PREFIX = "https://ok24-server.com/.netlify/functions/subscription/"
        private const val DEFAULT_MOBILE_API_KEY = "mob_a7f3c9e1b2d4f6a8e0c5b7d9f1a3e5c7"

        fun isPremiumStatus(status: String?): Boolean {
            val tokens = status
                .orEmpty()
                .trim()
                .lowercase()
                .split(Regex("[^a-z0-9]+"))
                .filter { it.isNotBlank() }
            if (tokens.isEmpty()) return false
            if (tokens.any { it == "inactive" || it == "expired" }) return false
            return tokens.any { token ->
                token == "active"
                    || token == "paid"
                    || token == "trial"
                    || token == "ok"
                    || token == "success"
            }
        }
    }
}
