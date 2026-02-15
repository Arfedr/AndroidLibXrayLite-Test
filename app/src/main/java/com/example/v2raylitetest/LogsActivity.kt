package com.example.v2raylitetest

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Button
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

class LogsActivity : AppCompatActivity() {

    private lateinit var logText: TextView
    private lateinit var logScroll: ScrollView
    private val uiHandler = Handler(Looper.getMainLooper())

    private val refreshRunnable = object : Runnable {
        override fun run() {
            renderLogs()
            uiHandler.postDelayed(this, 500L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_logs)

        logText = findViewById(R.id.logText)
        logScroll = findViewById(R.id.scrollLogs)
        val btnCopy = findViewById<Button>(R.id.btnCopyLogs)
        val btnClear = findViewById<Button>(R.id.btnClearLogs)
        val btnOpenConnection = findViewById<Button>(R.id.btnOpenConnection)

        btnCopy.setOnClickListener {
            val text = AppLogStore.snapshot()
            val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            clipboard.setPrimaryClip(ClipData.newPlainText("Z-NET logs", text))
            Toast.makeText(this, "Logs copied", Toast.LENGTH_SHORT).show()
        }

        btnClear.setOnClickListener {
            AppLogStore.clear()
            renderLogs()
        }

        btnOpenConnection.setOnClickListener { finish() }

        renderLogs()
    }

    override fun onResume() {
        super.onResume()
        uiHandler.post(refreshRunnable)
    }

    override fun onPause() {
        super.onPause()
        uiHandler.removeCallbacks(refreshRunnable)
    }

    private fun renderLogs() {
        val text = AppLogStore.snapshot().ifBlank { "No logs yet" }
        logText.text = text
        logScroll.post { logScroll.fullScroll(ScrollView.FOCUS_DOWN) }
    }
}
