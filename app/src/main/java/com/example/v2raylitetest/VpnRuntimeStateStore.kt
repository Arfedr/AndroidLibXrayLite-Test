package com.example.v2raylitetest

import android.content.Context

object VpnRuntimeStateStore {
    private const val PREFS = "vpn_runtime_state"
    private const val KEY_STATE = "state"
    private const val KEY_TS = "ts"

    fun write(context: Context, state: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_STATE, state)
            .putLong(KEY_TS, System.currentTimeMillis())
            .apply()
    }

    fun readState(context: Context): String {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_STATE, "")
            .orEmpty()
            .trim()
            .uppercase()
    }

    fun readTimestamp(context: Context): Long {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getLong(KEY_TS, 0L)
    }
}
