package com.example.v2raylitetest.settings

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

class SettingsStore(context: Context) {

    private val prefs = context.getSharedPreferences("cabinet_settings", Context.MODE_PRIVATE)

    data class Settings(
        val dns: String = "1.1.1.1,8.8.8.8",
        val socksPort: Int = 10808,
        val language: String = "ru",
        val routingMode: String = ROUTING_MODE_ALL_VPN,
        val routingRules: List<String> = emptyList(),
        val selectedApps: List<String> = emptyList(),
        val mtu: Int = 1500,
        val animationsEnabled: Boolean = true,
        val connectionStatsVisible: Boolean = true,
    )

    fun read(): Settings {
        val rulesJson = prefs.getString(KEY_ROUTING_RULES, "[]").orEmpty()
        val rules = runCatching {
            val arr = JSONArray(rulesJson)
            buildList {
                for (i in 0 until arr.length()) {
                    add(arr.optString(i).orEmpty())
                }
            }.map { it.trim() }.filter { it.isNotEmpty() }
        }.getOrDefault(emptyList())
        val appsJson = prefs.getString(KEY_SELECTED_APPS, "[]").orEmpty()
        val selectedApps = runCatching {
            val arr = JSONArray(appsJson)
            buildList {
                for (i in 0 until arr.length()) {
                    add(arr.optString(i).orEmpty())
                }
            }.map { it.trim() }.filter { it.isNotEmpty() }
        }.getOrDefault(emptyList())
        val routingMode = normalizeRoutingMode(
            prefs.getString(KEY_ROUTING_MODE, ROUTING_MODE_ALL_VPN).orEmpty()
        )

        val storedMtu = prefs.getInt(KEY_MTU, 1500)
        val effectiveMtu = when {
            storedMtu == 1400 -> 1500
            else -> storedMtu
        }.coerceIn(576, 1500)

        return Settings(
            dns = prefs.getString(KEY_DNS, "1.1.1.1,8.8.8.8").orEmpty().ifBlank { "1.1.1.1,8.8.8.8" },
            socksPort = prefs.getInt(KEY_SOCKS_PORT, 10808),
            language = prefs.getString(KEY_LANGUAGE, "ru").orEmpty().ifBlank { "ru" },
            routingMode = routingMode,
            routingRules = rules,
            selectedApps = selectedApps,
            mtu = effectiveMtu,
            animationsEnabled = prefs.getBoolean(KEY_ANIMATIONS_ENABLED, true),
            connectionStatsVisible = prefs.getBoolean(KEY_CONNECTION_STATS_VISIBLE, true),
        )
    }

    fun update(partial: JSONObject): Settings {
        val current = read()
        val hasRoutingRules = partial.has(KEY_ROUTING_RULES) || partial.has(KEY_ROUTING_DOMAINS) || partial.has(KEY_DOMAINS)
        val hasSelectedApps = partial.has(KEY_SELECTED_APPS) || partial.has(KEY_APPS)
        val nextRoutingModeRaw = when {
            partial.has(KEY_ROUTING_MODE) -> partial.optString(KEY_ROUTING_MODE, current.routingMode)
            partial.has(KEY_ROUTING_MODE_ALT) -> partial.optString(KEY_ROUTING_MODE_ALT, current.routingMode)
            else -> current.routingMode
        }
        val nextDns = when {
            partial.has(KEY_DNS) -> partial.optString(KEY_DNS, current.dns)
            partial.has(KEY_VPN_DNS) -> partial.optString(KEY_VPN_DNS, current.dns)
            else -> current.dns
        }
        val nextSocksPort = when {
            partial.has(KEY_SOCKS_PORT) -> partial.optInt(KEY_SOCKS_PORT, current.socksPort)
            partial.has(KEY_LOCAL_SOCKS_PORT) -> partial.optInt(KEY_LOCAL_SOCKS_PORT, current.socksPort)
            else -> current.socksPort
        }
        val nextMtu = when {
            partial.has(KEY_MTU) -> partial.optInt(KEY_MTU, current.mtu)
            else -> current.mtu
        }
        val nextRoutingRules = if (hasRoutingRules) {
            val arr = when {
                partial.has(KEY_ROUTING_RULES) -> partial.optJSONArray(KEY_ROUTING_RULES)
                partial.has(KEY_ROUTING_DOMAINS) -> partial.optJSONArray(KEY_ROUTING_DOMAINS)
                partial.has(KEY_DOMAINS) -> partial.optJSONArray(KEY_DOMAINS)
                else -> null
            }
            if (arr != null) {
                buildList {
                    for (i in 0 until arr.length()) {
                        add(arr.optString(i).orEmpty())
                    }
                }.map { it.trim() }.filter { it.isNotEmpty() }
            } else {
                val raw = when {
                    partial.has(KEY_ROUTING_RULES) -> partial.optString(KEY_ROUTING_RULES)
                    partial.has(KEY_ROUTING_DOMAINS) -> partial.optString(KEY_ROUTING_DOMAINS)
                    partial.has(KEY_DOMAINS) -> partial.optString(KEY_DOMAINS)
                    else -> ""
                }
                parseListText(raw)
            }
        } else {
            current.routingRules
        }
        val nextSelectedApps = if (hasSelectedApps) {
            val arr = when {
                partial.has(KEY_SELECTED_APPS) -> partial.optJSONArray(KEY_SELECTED_APPS)
                partial.has(KEY_APPS) -> partial.optJSONArray(KEY_APPS)
                else -> null
            }
            if (arr != null) {
                buildList {
                    for (i in 0 until arr.length()) {
                        add(arr.optString(i).orEmpty())
                    }
                }.map { it.trim() }.filter { it.isNotEmpty() }
            } else {
                val raw = when {
                    partial.has(KEY_SELECTED_APPS) -> partial.optString(KEY_SELECTED_APPS)
                    partial.has(KEY_APPS) -> partial.optString(KEY_APPS)
                    else -> ""
                }
                parseListText(raw)
            }
        } else {
            current.selectedApps
        }
        val nextAnimationsEnabled = when {
            partial.has(KEY_ANIMATIONS_ENABLED) -> partial.optBoolean(KEY_ANIMATIONS_ENABLED, current.animationsEnabled)
            partial.has(KEY_DISABLE_ANIMATIONS) -> !partial.optBoolean(KEY_DISABLE_ANIMATIONS, !current.animationsEnabled)
            partial.has(KEY_INTERFACE_DISABLE_ANIMATIONS) -> !partial.optBoolean(KEY_INTERFACE_DISABLE_ANIMATIONS, !current.animationsEnabled)
            else -> current.animationsEnabled
        }
        val nextConnectionStatsVisible = when {
            partial.has(KEY_CONNECTION_STATS_VISIBLE) -> partial.optBoolean(KEY_CONNECTION_STATS_VISIBLE, current.connectionStatsVisible)
            partial.has(KEY_CONNECTION_STATS_VISIBLE_ALT) -> partial.optBoolean(KEY_CONNECTION_STATS_VISIBLE_ALT, current.connectionStatsVisible)
            else -> current.connectionStatsVisible
        }
        val next = Settings(
            dns = nextDns,
            socksPort = nextSocksPort,
            language = if (partial.has(KEY_LANGUAGE)) partial.optString(KEY_LANGUAGE, current.language) else current.language,
            routingMode = normalizeRoutingMode(nextRoutingModeRaw),
            routingRules = nextRoutingRules,
            selectedApps = nextSelectedApps,
            mtu = nextMtu,
            animationsEnabled = nextAnimationsEnabled,
            connectionStatsVisible = nextConnectionStatsVisible,
        )

        val rulesArray = JSONArray()
        next.routingRules.forEach { rulesArray.put(it) }
        val selectedAppsArray = JSONArray()
        next.selectedApps.forEach { selectedAppsArray.put(it) }

        prefs.edit()
            .putString(KEY_DNS, next.dns)
            .putInt(KEY_SOCKS_PORT, next.socksPort)
            .putString(KEY_LANGUAGE, if (next.language == "en") "en" else "ru")
            .putString(KEY_ROUTING_MODE, next.routingMode)
            .putString(KEY_ROUTING_RULES, rulesArray.toString())
            .putString(KEY_SELECTED_APPS, selectedAppsArray.toString())
            .putInt(KEY_MTU, next.mtu.coerceIn(576, 1500))
            .putBoolean(KEY_ANIMATIONS_ENABLED, next.animationsEnabled)
            .putBoolean(KEY_CONNECTION_STATS_VISIBLE, next.connectionStatsVisible)
            .putBoolean(KEY_MTU_USER_SET, partial.has(KEY_MTU) || prefs.getBoolean(KEY_MTU_USER_SET, false))
            .apply()

        return read()
    }

    fun toJson(settings: Settings = read()): JSONObject {
        return JSONObject().apply {
            put(KEY_DNS, settings.dns)
            put(KEY_VPN_DNS, settings.dns)
            put(KEY_SOCKS_PORT, settings.socksPort)
            put(KEY_LOCAL_SOCKS_PORT, settings.socksPort)
            put(KEY_LANGUAGE, settings.language)
            put(KEY_MTU, settings.mtu)
            put(KEY_ROUTING_MODE, settings.routingMode)
            put(KEY_ROUTING_MODE_ALT, settings.routingMode)
            put(KEY_ROUTING_RULES, JSONArray(settings.routingRules))
            put(KEY_ROUTING_DOMAINS, JSONArray(settings.routingRules))
            put(KEY_DOMAINS, JSONArray(settings.routingRules))
            put(KEY_SELECTED_APPS, JSONArray(settings.selectedApps))
            put(KEY_APPS, JSONArray(settings.selectedApps))
            put(KEY_ANIMATIONS_ENABLED, settings.animationsEnabled)
            put(KEY_DISABLE_ANIMATIONS, !settings.animationsEnabled)
            put(KEY_INTERFACE_DISABLE_ANIMATIONS, !settings.animationsEnabled)
            put(KEY_CONNECTION_STATS_VISIBLE, settings.connectionStatsVisible)
            put(KEY_CONNECTION_STATS_VISIBLE_ALT, settings.connectionStatsVisible)
            put(
                "routing",
                JSONObject()
                    .put("mode", settings.routingMode)
                    .put("domains", JSONArray(settings.routingRules))
            )
            put(
                "service",
                JSONObject()
                    .put(KEY_VPN_DNS, settings.dns)
                    .put(KEY_LOCAL_SOCKS_PORT, settings.socksPort)
                    .put(KEY_MTU, settings.mtu)
                    .put(KEY_APPS, JSONArray(settings.selectedApps))
            )
        }
    }

    private fun parseListText(raw: String?): List<String> {
        return raw.orEmpty()
            .split(',', ';', '\n', '\t', ' ')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
    }

    private fun normalizeRoutingMode(raw: String?): String {
        return when (raw.orEmpty().trim().lowercase()) {
            ROUTING_MODE_ONLY_SELECTED -> ROUTING_MODE_ONLY_SELECTED
            ROUTING_MODE_ALL_EXCEPT_SELECTED -> ROUTING_MODE_ALL_EXCEPT_SELECTED
            else -> ROUTING_MODE_ALL_VPN
        }
    }

    companion object {
        const val KEY_DNS = "dns"
        const val KEY_VPN_DNS = "vpn_dns"
        const val KEY_SOCKS_PORT = "socksPort"
        const val KEY_LOCAL_SOCKS_PORT = "local_socks_port"
        const val KEY_LANGUAGE = "language"
        const val KEY_ROUTING_MODE = "routingMode"
        const val KEY_ROUTING_MODE_ALT = "routing_mode"
        const val KEY_ROUTING_RULES = "routingRules"
        const val KEY_ROUTING_DOMAINS = "routingDomains"
        const val KEY_DOMAINS = "domains"
        const val KEY_SELECTED_APPS = "selectedApps"
        const val KEY_APPS = "apps"
        const val KEY_MTU = "mtu"
        const val KEY_MTU_USER_SET = "mtuUserSet"
        const val KEY_ANIMATIONS_ENABLED = "animationsEnabled"
        const val KEY_DISABLE_ANIMATIONS = "disableAnimations"
        const val KEY_INTERFACE_DISABLE_ANIMATIONS = "interface_disable_animations"
        const val KEY_CONNECTION_STATS_VISIBLE = "connectionStatsVisible"
        const val KEY_CONNECTION_STATS_VISIBLE_ALT = "connection_stats_visible"

        const val ROUTING_MODE_ALL_VPN = "all_vpn"
        const val ROUTING_MODE_ONLY_SELECTED = "only_selected"
        const val ROUTING_MODE_ALL_EXCEPT_SELECTED = "all_except_selected"
    }
}
