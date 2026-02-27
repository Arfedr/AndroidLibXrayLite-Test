package com.example.v2raylitetest.ui.screens.main

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.core.content.ContextCompat
import com.example.v2raylitetest.AppLog
import com.example.v2raylitetest.ZNetVpnService
import com.example.v2raylitetest.bridge.CabinetBridge
import com.example.v2raylitetest.settings.SettingsStore
import com.example.v2raylitetest.vpn.VpnFacade
import com.example.v2raylitetest.webview.WebAppAssetLoader
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity(), VpnFacade.Host {

    private lateinit var vpnPermissionLauncher: ActivityResultLauncher<Intent>
    private lateinit var notificationPermissionLauncher: ActivityResultLauncher<String>

    private lateinit var settingsStore: SettingsStore
    private lateinit var vpnFacade: VpnFacade
    private lateinit var assetLoader: WebAppAssetLoader

    @Volatile private var bridge: CabinetBridge? = null
    @Volatile private var pendingStartConfig: String? = null
    @Volatile private var pendingRemark: String = "-"
    @Volatile private var pendingXraySha: String = "-"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        settingsStore = SettingsStore(applicationContext)
        vpnFacade = VpnFacade(
            appContext = applicationContext,
            host = this,
            onStatus = { status -> bridge?.pushEvent("znet:vpnStatus", status) }
        )
        assetLoader = WebAppAssetLoader(applicationContext) { buildPageData() }

        vpnPermissionLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) {
                ensureNotificationPermissionAndStartService()
            } else {
                AppLog.w(TAG, "VPN permission denied")
            }
        }

        notificationPermissionLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            startVpnServiceNow()
        }

        setContent {
            MaterialTheme {
                Surface {
                    WebAppHostScreen(
                        assetLoader = assetLoader,
                        createBridge = { webView: WebView ->
                            CabinetBridge(webView, vpnFacade, settingsStore)
                        },
                        onBridgeReady = { readyBridge ->
                            bridge = readyBridge
                            bridge?.pushEvent("znet:settings", settingsStore.toJson())
                            bridge?.pushEvent("znet:profile", vpnFacade.getProfileJson())
                            bridge?.pushEvent("znet:servers", JSONObject().put("items", vpnFacade.getServersJson()))
                        }
                    )
                }
            }
        }
    }

    override fun onDestroy() {
        vpnFacade.release()
        super.onDestroy()
    }

    private fun buildPageData(): JSONObject {
        return JSONObject().apply {
            put("platform", "android")
            put("userId", 0)
            put("assetsBaseUrl", "")
            put("profile", vpnFacade.getProfileJson())
            put("subscriptionUrl", "")
            put("subscriptionUrlEncoded", "")
            put("instructions", JSONObject().put("steps", JSONArray()).put("apps", JSONArray()))
        }
    }

    override fun startVpnForegroundService(configText: String?, remark: String, xraySha: String) {
        pendingStartConfig = configText
        pendingRemark = remark
        pendingXraySha = xraySha

        val intent = VpnService.prepare(this)
        if (intent != null) {
            vpnPermissionLauncher.launch(intent)
        } else {
            ensureNotificationPermissionAndStartService()
        }
    }

    override fun requestVpnStopService() {
        runCatching {
            val i = Intent(this, ZNetVpnService::class.java).apply { action = ZNetVpnService.ACTION_STOP }
            startService(i)
        }.onFailure {
            AppLog.e(TAG, "failed to request VPN stop: ${it.message}", it)
        }
    }

    private fun ensureNotificationPermissionAndStartService() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            if (granted) {
                startVpnServiceNow()
            } else {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        } else {
            startVpnServiceNow()
        }
    }

    private fun startVpnServiceNow() {
        runCatching {
            val i = Intent(this, ZNetVpnService::class.java).apply {
                action = ZNetVpnService.ACTION_START
                putExtra(ZNetVpnService.EXTRA_CONFIG_TEXT, pendingStartConfig)
                putExtra(ZNetVpnService.EXTRA_REMARK, pendingRemark)
                putExtra(ZNetVpnService.EXTRA_XRAY_SHA256, pendingXraySha)
            }
            ContextCompat.startForegroundService(this, i)
        }.onFailure {
            AppLog.e(TAG, "failed to start VPN service: ${it.message}", it)
            bridge?.pushEvent(
                "znet:error",
                JSONObject().put("message", "failed to start service").put("stack", it.stackTraceToString())
            )
        }
    }

    companion object {
        private const val TAG = "CabinetMainActivity"
    }
}
