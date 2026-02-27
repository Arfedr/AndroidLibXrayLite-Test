package com.example.v2raylitetest.ui.screens.main

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Build
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.example.v2raylitetest.AppLog
import com.example.v2raylitetest.bridge.CabinetBridge
import com.example.v2raylitetest.webview.CabinetChromeClient
import com.example.v2raylitetest.webview.CabinetWebViewClient
import com.example.v2raylitetest.webview.WebAppAssetLoader

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebAppHostScreen(
    assetLoader: WebAppAssetLoader,
    createBridge: (WebView) -> CabinetBridge,
    onBridgeReady: (CabinetBridge) -> Unit,
) {
    val loading = remember { mutableStateOf(true) }
    val error = remember { mutableStateOf<String?>(null) }
    val webViewRef = remember { mutableStateOf<WebView?>(null) }

    Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { context ->
                WebView(context).apply {
                    setBackgroundColor(Color.WHITE)
                    setLayerType(WebView.LAYER_TYPE_HARDWARE, null)

                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.databaseEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = true
                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    settings.cacheMode = WebSettings.LOAD_NO_CACHE
                    settings.setSupportZoom(false)
                    settings.builtInZoomControls = false
                    settings.displayZoomControls = false
                    settings.mediaPlaybackRequiresUserGesture = true
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        settings.safeBrowsingEnabled = true
                    }

                    val bridge = createBridge(this)
                    onBridgeReady(bridge)
                    addJavascriptInterface(bridge, "NativeBridge")

                    webChromeClient = CabinetChromeClient()
                    webViewClient = CabinetWebViewClient(assetLoader.loader) { isLoading, pageError ->
                        loading.value = isLoading
                        if (pageError != null) {
                            error.value = pageError
                            AppLog.e("CabinetWebViewJs", pageError)
                        }
                    }

                    loadUrl(WebAppAssetLoader.START_URL)
                    webViewRef.value = this
                }
            }
        )

        if (loading.value) {
            CircularProgressIndicator(modifier = Modifier.align(Alignment.Center))
        }

        error.value?.let { message ->
            Text(
                text = message,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(8.dp)
                    .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.92f))
                    .padding(8.dp)
            )
        }
    }

    LaunchedEffect(loading.value) {
        if (!loading.value) {
            val wv = webViewRef.value ?: return@LaunchedEffect
            val bootstrapJs = """
                (function(){
                  try {
                    window.ZNET = {
                      getAppInfo: function(){ return JSON.parse(NativeBridge.getAppInfo()); },
                      getVpnStatus: function(){ return JSON.parse(NativeBridge.getVpnStatus()); },
                      startVpn: function(payload){ return JSON.parse(NativeBridge.startVpn(JSON.stringify(payload || {}))); },
                      stopVpn: function(){ return JSON.parse(NativeBridge.stopVpn()); },
                      getSettings: function(){ return JSON.parse(NativeBridge.getSettings()); },
                      setSettings: function(payload){ return JSON.parse(NativeBridge.setSettings(JSON.stringify(payload || {}))); },
                      getProfile: function(){ return JSON.parse(NativeBridge.getProfile()); },
                      getServers: function(){ return JSON.parse(NativeBridge.getServers()); },
                      setServer: function(serverId){ return JSON.parse(NativeBridge.setServer(serverId || '')); },
                      addSubscriptionUrl: function(url){ return JSON.parse(NativeBridge.addSubscriptionUrl(url || '')); },
                      importSubscription: function(url){ return JSON.parse(NativeBridge.importSubscription(url || '')); }
                    };
                    window.ZNET_BRIDGE = window.ZNET_BRIDGE || {};
                    window.ZNET_BRIDGE.vpn = {
                      getStatus: function(){ return window.ZNET.getVpnStatus().data || { state: 'disconnected' }; },
                      connect: function(){ return window.ZNET.startVpn({}); },
                      disconnect: function(){ return window.ZNET.stopVpn(); }
                    };
                    if (window.NativeBridge && typeof window.NativeBridge.markReady === 'function') {
                      window.NativeBridge.markReady();
                    }
                    return JSON.stringify({ready: document.readyState, hasBody: !!document.body, hasRoot: !!document.body});
                  } catch (e) {
                    return JSON.stringify({ready:'error', hasBody:false, hasRoot:false, message:String(e)});
                  }
                })();
            """.trimIndent()
            wv.evaluateJavascript(bootstrapJs) { probe ->
                AppLog.i("CabinetWebViewJs", "probe=$probe")
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            // WebView lifecycle is handled by AndroidView view disposal.
        }
    }
}
