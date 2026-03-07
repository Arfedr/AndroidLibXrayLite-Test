package com.example.v2raylitetest

import android.content.Intent
import android.graphics.drawable.Icon
import android.net.VpnService
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.core.content.ContextCompat

class VpnQuickTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        refreshTile()
    }

    override fun onClick() {
        super.onClick()
        val current = currentState()
        val isRunning = current == "RUNNING" || current == "STARTING"
        if (isRunning) {
            startService(Intent(this, ZNetVpnService::class.java).apply { action = ZNetVpnService.ACTION_STOP })
            refreshTile()
            return
        }

        if (VpnService.prepare(this) != null) {
            launchMainScreen()
            return
        }

        val intent = Intent(this, ZNetVpnService::class.java).apply {
            action = ZNetVpnService.ACTION_START
        }
        ContextCompat.startForegroundService(this, intent)
        refreshTile()
    }

    override fun onTileAdded() {
        super.onTileAdded()
        refreshTile()
    }

    private fun refreshTile() {
        val tile = qsTile ?: return
        val current = currentState()
        val isRunning = current == "RUNNING" || current == "STARTING"
        tile.state = if (isRunning) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = "Z-NET"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            tile.icon = Icon.createWithResource(this, R.drawable.ic_qs_tile)
        }
        tile.updateTile()
    }

    private fun currentState(): String {
        val fromMemory = ZNetVpnService.currentStateForUi.trim().uppercase()
        val fromStore = VpnRuntimeStateStore.readState(this)
        val stateTs = VpnRuntimeStateStore.readTimestamp(this)
        if (fromStore.isBlank()) return fromMemory
        if (fromMemory.isBlank()) return fromStore
        return if (stateTs > 0L) fromStore else fromMemory
    }

    private fun launchMainScreen() {
        val intent = Intent(this, WebUiActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            action = Intent.ACTION_MAIN
            putExtra(EXTRA_OPEN_SCREEN, "connection")
            putExtra(EXTRA_FROM_QS_TILE, true)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(intent)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }

    companion object {
        const val EXTRA_OPEN_SCREEN = "open_screen"
        const val EXTRA_FROM_QS_TILE = "from_qs_tile"
    }
}
