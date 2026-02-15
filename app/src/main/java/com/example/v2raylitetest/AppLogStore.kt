package com.example.v2raylitetest

import android.util.Log
import java.text.SimpleDateFormat
import java.util.ArrayDeque
import java.util.Date
import java.util.Locale

object AppLogStore {
    private const val MAX_LINES = 2000
    private val lock = Any()
    private val lines = ArrayDeque<String>(MAX_LINES)
    private val timeFormat = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)

    fun append(levelTag: String, message: String) {
        val rows = message.lineSequence().toList()
        synchronized(lock) {
            for (row in rows) {
                if (row.isBlank()) continue
                lines.addLast("${timeFormat.format(Date())} $levelTag $row")
            }
            while (lines.size > MAX_LINES) {
                lines.removeFirst()
            }
        }
    }

    fun snapshot(): String {
        synchronized(lock) {
            return lines.joinToString(separator = "\n")
        }
    }

    fun clear() {
        synchronized(lock) {
            lines.clear()
        }
    }
}

object AppLog {
    fun i(tag: String, message: String) {
        Log.i(tag, message)
        AppLogStore.append("I/$tag", message)
    }

    fun w(tag: String, message: String, throwable: Throwable? = null) {
        if (throwable == null) {
            Log.w(tag, message)
            AppLogStore.append("W/$tag", message)
        } else {
            Log.w(tag, message, throwable)
            AppLogStore.append("W/$tag", "$message\n${Log.getStackTraceString(throwable)}")
        }
    }

    fun e(tag: String, message: String, throwable: Throwable? = null) {
        if (throwable == null) {
            Log.e(tag, message)
            AppLogStore.append("E/$tag", message)
        } else {
            Log.e(tag, message, throwable)
            AppLogStore.append("E/$tag", "$message\n${Log.getStackTraceString(throwable)}")
        }
    }
}
