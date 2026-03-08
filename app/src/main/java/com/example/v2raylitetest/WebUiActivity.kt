package com.example.v2raylitetest

import android.Manifest
import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewTreeObserver
import android.view.animation.AccelerateDecelerateInterpolator
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.JavascriptInterface
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewAssetLoader
import com.example.v2raylitetest.settings.SettingsStore
import com.example.v2raylitetest.vpn.VpnFacade
import org.json.JSONObject
import android.os.SystemClock
import java.io.File
import java.io.FileOutputStream
import java.util.zip.ZipFile

class WebUiActivity : AppCompatActivity(), VpnFacade.Host {

    private lateinit var webView: WebView
    private lateinit var vpnFacade: VpnFacade
    private lateinit var settingsStore: SettingsStore
    private lateinit var backendApi: BackendApiRepository
    private lateinit var bridge: ZNetWebBridge
    private lateinit var assetLoader: WebViewAssetLoader
    private lateinit var nativePreloader: View
    private lateinit var nativePreloaderContent: View
    private lateinit var nativePreloaderWhite: View
    private lateinit var nativePreloaderBlue: View
    private lateinit var nativePreloaderFallback: View
    private lateinit var nativePreloaderFallbackText: TextView
    private lateinit var nativePreloaderRetryButton: Button
    private lateinit var nativePreloaderContinueButton: Button
    private var nativePreloaderIntroAnimator: AnimatorSet? = null
    private var nativePreloaderLoopAnimator: AnimatorSet? = null
    private var nativePreloaderFallbackRunnable: Runnable? = null
    @Volatile private var preloaderHideRequested = false
    @Volatile private var preloaderHideInProgress = false
    @Volatile private var appReadyReceived = false
    @Volatile private var appReadyAtMs: Long = 0L
    @Volatile private var webAppFallbackUsed = false
    private lateinit var runtimeWebRoot: File

    @Volatile private var pendingStartConfig: String? = null
    @Volatile private var pendingRemark: String = "-"
    @Volatile private var pendingXraySha: String = "-"
    @Volatile private var forceOpenConnectionScreen = false
    @Volatile private var connectionNavAttempts = 0

    private val vpnPermissionLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == RESULT_OK) {
            ensureNotificationPermissionAndStartService()
        } else {
            Log.w(TAG_WEBVIEW, "VPN permission denied")
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        startVpnServiceNow()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        setContentView(R.layout.activity_web_main)

        settingsStore = SettingsStore(applicationContext)
        backendApi = BackendApiRepository(applicationContext)
        runtimeWebRoot = File(filesDir, "web_runtime")
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        webView = findViewById(R.id.webView)
        vpnFacade = VpnFacade(
            appContext = applicationContext,
            host = this,
            onStatus = { status ->
                emitEvent(
                    JSONObject()
                        .put("type", "vpn.statusChanged")
                        .put("payload", status)
                )
            }
        )

        bridge = ZNetWebBridge(
            context = this,
            vpnFacade = vpnFacade,
            settingsStore = settingsStore,
            backendApi = backendApi,
            onOpenUrl = { url -> openExternalUrl(url) },
            onToast = { text -> Toast.makeText(this, text, Toast.LENGTH_SHORT).show() },
            onBridgeLog = { level, message ->
                when (level) {
                    "e" -> Log.e(TAG_BRIDGE, message)
                    "w" -> Log.w(TAG_BRIDGE, message)
                    else -> Log.d(TAG_BRIDGE, message)
                }
            },
            onEmitEvent = { event -> emitEvent(event) },
            onAppReady = { payload ->
                Log.d(TAG_WEBVIEW, "Native app-ready received: $payload")
                runOnUiThread {
                    appReadyReceived = true
                    appReadyAtMs = SystemClock.uptimeMillis()
                    requestHideNativePreloaderWhenStable()
                }
            },
            onAppStartupError = { message ->
                runOnUiThread {
                    showNativePreloaderFallback(message)
                }
            }
        )

        bindNativePreloaderViews()
        showNativePreloader("startup")
        configureWebView(webView)
        webView.addJavascriptInterface(bridge, "ZNetNative")
        webView.addJavascriptInterface(AndroidReadyBridge(), "AndroidBridge")
        installBridgeContractAtDocumentStart(webView)
        loadWebApp(webView)
        handleIncomingIntent(intent)
    }

    override fun onDestroy() {
        cancelNativePreloaderAnimations()
        clearNativePreloaderFallbackTimer()
        vpnFacade.release()
        webView.apply {
            stopLoading()
            removeJavascriptInterface("ZNetNative")
            removeJavascriptInterface("AndroidBridge")
            destroy()
        }
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
    }

    override fun onPause() {
        webView.onPause()
        webView.pauseTimers()
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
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
            val intent = Intent(this, ZNetVpnService::class.java).apply { action = ZNetVpnService.ACTION_STOP }
            startService(intent)
        }.onFailure { throwable ->
            Log.e(TAG_BRIDGE, "Failed to request VPN stop", throwable)
        }
    }

    private fun configureWebView(target: WebView) {
        target.setBackgroundColor(Color.BLACK)
        target.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            // Required for file://android_asset web app that loads local SVG/video/font resources.
            allowFileAccessFromFileURLs = true
            allowUniversalAccessFromFileURLs = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        }
        target.isVerticalScrollBarEnabled = false
        target.isHorizontalScrollBarEnabled = false

        target.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                Log.d(
                    TAG_WEBVIEW_CONSOLE,
                    "console ${consoleMessage.messageLevel()} ${consoleMessage.sourceId()}:${consoleMessage.lineNumber()} ${consoleMessage.message()}"
                )
                return true
            }
        }

        target.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val shouldOverride = handleNavigation(request.url)
                Log.d(TAG_WEBVIEW, "shouldOverrideUrlLoading(request) url=${request.url} override=$shouldOverride")
                return shouldOverride
            }

            @Suppress("OVERRIDE_DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                val shouldOverride = handleNavigation(Uri.parse(url))
                Log.d(TAG_WEBVIEW, "shouldOverrideUrlLoading(url) url=$url override=$shouldOverride")
                return shouldOverride
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: android.webkit.WebResourceError
            ) {
                Log.e(
                    TAG_WEBVIEW,
                    "onReceivedError code=${error.errorCode} desc=${error.description} url=${request.url}"
                )
                if (request.isForMainFrame) {
                    showNativePreloaderFallback(
                        "Loading failed (${error.errorCode}). Tap retry."
                    )
                }
                maybeLoadWebAppFallback(view, request, error.errorCode, error.description?.toString())
                super.onReceivedError(view, request, error)
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                Log.e(
                    TAG_WEBVIEW,
                    "onReceivedHttpError code=${errorResponse.statusCode} reason=${errorResponse.reasonPhrase} url=${request.url}"
                )
                super.onReceivedHttpError(view, request, errorResponse)
            }

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val response = assetLoader.shouldInterceptRequest(request.url)
                if (request.url.host.equals(APP_ASSETS_HOST, ignoreCase = true)) {
                    Log.d(TAG_WEBVIEW, "intercept(request) url=${request.url} hit=${response != null}")
                }
                return response
            }

            @Suppress("OVERRIDE_DEPRECATION")
            override fun shouldInterceptRequest(view: WebView, url: String): WebResourceResponse? {
                val uri = Uri.parse(url)
                val response = assetLoader.shouldInterceptRequest(uri)
                if (uri.host.equals(APP_ASSETS_HOST, ignoreCase = true)) {
                    Log.d(TAG_WEBVIEW, "intercept(url) url=$url hit=${response != null}")
                }
                return response
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                Log.d(TAG_WEBVIEW, "onPageFinished url=$url")
                injectBridgeContract(view)
                if (forceOpenConnectionScreen) {
                    scheduleNavigateToConnectionScreen()
                }
                emitEvent(
                    JSONObject()
                        .put("type", "vpn.statusChanged")
                        .put("payload", vpnFacade.getVpnStatusJson())
                )
                runCatching {
                    bridge.request(
                        JSONObject()
                            .put("id", "bootstrap_sync")
                            .put("method", "profile.sync")
                            .put("params", JSONObject())
                            .toString()
                    )
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                Log.e(
                    TAG_WEBVIEW,
                    "WebView renderer gone: didCrash=${detail.didCrash()} priorityAtExit=${detail.rendererPriorityAtExit()}"
                )
                recoverFromRendererGone()
                return true
            }
        }
    }

    private fun loadWebApp(view: WebView) {
        appReadyReceived = false
        webAppFallbackUsed = false
        view.loadUrl(WEB_APP_URL)
    }

    private fun maybeLoadWebAppFallback(
        view: WebView,
        request: WebResourceRequest,
        errorCode: Int,
        errorDescription: String?
    ) {
        if (webAppFallbackUsed) return
        if (!request.isForMainFrame) return
        if (!request.url.toString().startsWith(WEB_APP_URL_BASE)) return
        val isFileNotFound = errorCode == ERROR_CODE_FILE_NOT_FOUND || (errorDescription?.contains("ERR_FILE_NOT_FOUND", true) == true)
        if (!isFileNotFound) return

        webAppFallbackUsed = true
        val runtimeUrl = ensureRuntimeWebAssetsAndGetAppUrl()
        if (runtimeUrl == null) {
            Log.e(TAG_WEBVIEW, "fallback failed: runtime web assets unavailable")
            return
        }
        Log.w(TAG_WEBVIEW, "Loading app.html via runtime fallback url=$runtimeUrl")
        view.loadUrl(runtimeUrl)
    }

    private fun injectBridgeContract(view: WebView) {
        val js = bridgeContractScript()
        view.evaluateJavascript(js, null)
    }

    private fun installBridgeContractAtDocumentStart(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            return
        }
        runCatching {
            WebViewCompat.addDocumentStartJavaScript(
                view,
                bridgeContractScript(),
                setOf("https://$APP_ASSETS_HOST")
            )
        }.onFailure {
            Log.w(TAG_WEBVIEW, "Failed to install document-start bridge script: ${it.message}")
        }
    }

    private fun bridgeContractScript(): String {
        return """
            (function () {
              if (window.__znetBridgeReady) return;
              function bindNativeReadyEventForwarder() {
                if (window.__znetNativeReadyForwarderBound) return;
                window.__znetNativeReadyForwarderBound = true;
                function forwardReady(detail) {
                  try {
                    if (window.ZNetNative && typeof window.ZNetNative.onAppReady === "function") {
                      var payload = detail && typeof detail === "object" ? detail : {};
                      window.ZNetNative.onAppReady(JSON.stringify(payload));
                    }
                  } catch (e) {}
                }
                window.addEventListener("znet:app-ready", function (event) {
                  var detail = event && event.detail && typeof event.detail === "object" ? event.detail : {};
                  window.__znetAppReadyDetail = detail;
                  forwardReady(detail);
                }, { once: true });
                if (window.__znetAppReadyDetail && typeof window.__znetAppReadyDetail === "object") {
                  forwardReady(window.__znetAppReadyDetail);
                }
              }
              function callNative(method, params) {
                if (!window.ZNetNative || typeof window.ZNetNative.request !== "function") {
                  return Promise.reject(new Error("native bridge unavailable"));
                }
                var req = JSON.stringify({ id: String(Date.now()) + "_" + Math.random().toString(16).slice(2), method: method, params: params || {} });
                var raw = window.ZNetNative.request(req);
                var parsed = {};
                try { parsed = JSON.parse(raw || "{}"); } catch (e) { throw new Error("bad native response"); }
                if (!parsed.ok) {
                  var msg = parsed && parsed.error && parsed.error.message ? parsed.error.message : "native error";
                  throw new Error(msg);
                }
                return Promise.resolve(parsed.data || {});
              }
              function mergeBootstrapData(baseData, payload) {
                var nextData = (baseData && typeof baseData === "object") ? baseData : {};
                var payloadObj = (payload && typeof payload === "object") ? payload : {};
                if (payloadObj.profile && typeof payloadObj.profile === "object") {
                  var baseProfile = (nextData.profile && typeof nextData.profile === "object") ? nextData.profile : {};
                  nextData.profile = Object.assign({}, baseProfile, payloadObj.profile);
                }
                if (typeof payloadObj.status === "string" && payloadObj.status.trim()) {
                  nextData.profile = nextData.profile || {};
                  nextData.profile.status = payloadObj.status.trim();
                }
                if (typeof payloadObj.subscriptionUrl === "string") {
                  nextData.subscriptionUrl = payloadObj.subscriptionUrl;
                }
                if (typeof payloadObj.subscriptionUrlEncoded === "string") {
                  nextData.subscriptionUrlEncoded = payloadObj.subscriptionUrlEncoded;
                }
                if (typeof payloadObj.operatorName === "string" && payloadObj.operatorName.trim()) {
                  nextData.operator = payloadObj.operatorName.trim();
                }
                if (payloadObj.subscription && typeof payloadObj.subscription === "object") {
                  nextData.subscription = Object.assign({}, nextData.subscription || {}, payloadObj.subscription);
                }
                if (Array.isArray(payloadObj.servers)) {
                  nextData.servers = payloadObj.servers;
                }
                return nextData;
              }
              function bootstrapPageDataFromNative() {
                var dataEl = document.getElementById("zvo-data");
                if (!dataEl || !window.ZNetNative || typeof window.ZNetNative.request !== "function") {
                  return;
                }
                var baseData = {};
                try {
                  baseData = JSON.parse(dataEl.textContent || "{}");
                } catch (e) {
                  baseData = {};
                }
                try {
                  var req = JSON.stringify({ id: "doc_start_bootstrap", method: "subscription.get", params: {} });
                  var raw = window.ZNetNative.request(req);
                  var parsed = JSON.parse(raw || "{}");
                  if (!parsed || parsed.ok !== true || !parsed.data || typeof parsed.data !== "object") {
                    return;
                  }
                  var merged = mergeBootstrapData(baseData, parsed.data);
                  dataEl.textContent = JSON.stringify(merged);
                  window.__znetBootstrapData = merged;
                } catch (e) {
                  window.__znetBootstrapError = String(e && e.message ? e.message : e || "");
                }
              }
              bootstrapPageDataFromNative();
              window.ZNetBridge = window.ZNetBridge || {};
              window.ZNetBridge.call = function (method, params) {
                return callNative(String(method || ""), params || {});
              };
              bindNativeReadyEventForwarder();
              window.ZNET_BRIDGE = window.ZNET_BRIDGE || {};
              window.ZNET_BRIDGE.call = window.ZNetBridge.call;
              window.ZNET_BRIDGE.vpn = {
                getStatus: function () { return callNative("vpn.status.get", {}); },
                connect: function (params) {
                  var payload = params || {};
                  try {
                    var selected = String(localStorage.getItem("znet_selected_server") || "").trim();
                    if (selected && !payload.serverUrl) payload.serverUrl = selected;
                  } catch (e) {}
                  return callNative("vpn.start", payload);
                },
                disconnect: function () { return callNative("vpn.stop", {}); }
              };
              window.ZNET_BRIDGE.apps = {
                list: function () { return callNative("apps.list", {}); },
                select: function (appId) {
                  return callNative("apps.select", {
                    appId: String(appId || ""),
                    serverId: String(appId || "")
                  });
                }
              };
              window.ZNET_BRIDGE.service = {
                getConfig: function () { return callNative("service.config.get", {}); },
                setConfig: function (config) {
                  return callNative("service.config.set", { config: config || {} });
                },
                getRouting: function () { return callNative("service.routing.get", {}); },
                setRouting: function (config) {
                  return callNative("service.routing.set", { config: config || {} });
                },
                listInstalledApps: function () { return callNative("service.apps.list", {}); },
                getLogs: function (limit) { return callNative("service.logs.get", { limit: Number(limit) || 300 }); },
                getTraffic: function () { return callNative("service.traffic.get", {}); }
              };
              window.__znetBridgeReady = true;
            })();
        """.trimIndent()
    }

    private fun bindNativePreloaderViews() {
        nativePreloader = findViewById(R.id.nativePreloader)
        nativePreloaderContent = findViewById(R.id.nativePreloaderContent)
        nativePreloaderWhite = findViewById(R.id.nativePreloaderWhite)
        nativePreloaderBlue = findViewById(R.id.nativePreloaderBlue)
        nativePreloaderFallback = findViewById(R.id.nativePreloaderFallback)
        nativePreloaderFallbackText = findViewById(R.id.nativePreloaderFallbackText)
        nativePreloaderRetryButton = findViewById(R.id.nativePreloaderRetryButton)
        nativePreloaderContinueButton = findViewById(R.id.nativePreloaderContinueButton)

        nativePreloaderRetryButton.setOnClickListener {
            appReadyReceived = false
            appReadyAtMs = 0L
            preloaderHideRequested = false
            preloaderHideInProgress = false
            nativePreloaderFallback.visibility = View.GONE
            showNativePreloader("retry")
            loadWebApp(webView)
        }
        nativePreloaderContinueButton.setOnClickListener {
            hideNativePreloader()
        }
    }

    private fun showNativePreloader(reason: String) {
        if (appReadyReceived && reason != "startup" && reason != "retry" && reason != "fallback") {
            return
        }
        Log.d(TAG_WEBVIEW, "showNativePreloader reason=$reason")
        if (nativePreloader.visibility != View.VISIBLE) {
            nativePreloader.alpha = 1f
            nativePreloader.visibility = View.VISIBLE
        }
        preloaderHideRequested = false
        preloaderHideInProgress = false
        nativePreloaderFallback.visibility = View.GONE
        startNativePreloaderAnimation()
        scheduleNativePreloaderFallback()
    }

    private fun requestHideNativePreloaderWhenStable() {
        if (preloaderHideRequested || preloaderHideInProgress) return
        preloaderHideRequested = true
        if (nativePreloader.visibility != View.VISIBLE) {
            preloaderHideRequested = false
            return
        }
        if (!webView.isAttachedToWindow || webView.width <= 0 || webView.height <= 0) {
            webView.postDelayed({ requestHideNativePreloaderWhenStable() }, 24L)
            return
        }
        val observer = webView.viewTreeObserver
        if (!observer.isAlive) {
            webView.postDelayed({ requestHideNativePreloaderWhenStable() }, 24L)
            return
        }
        val listener = object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                if (webView.viewTreeObserver.isAlive) {
                    webView.viewTreeObserver.removeOnPreDrawListener(this)
                }
                webView.postOnAnimation { verifyWebUiStableAndHide() }
                return true
            }
        }
        observer.addOnPreDrawListener(listener)
    }

    private fun verifyWebUiStableAndHide(retryLeft: Int = 12) {
        if (nativePreloader.visibility != View.VISIBLE) {
            preloaderHideRequested = false
            return
        }
        val elapsedAfterReady = SystemClock.uptimeMillis() - appReadyAtMs
        if (elapsedAfterReady < 220L) {
            webView.postDelayed({ verifyWebUiStableAndHide(retryLeft) }, 40L)
            return
        }
        probeWebViewUiReady { isReady ->
            if (isReady) {
                webView.postDelayed({ hideNativePreloader() }, 32L)
            } else if (retryLeft > 0) {
                webView.postDelayed({ verifyWebUiStableAndHide(retryLeft - 1) }, 90L)
            } else {
                hideNativePreloader()
            }
        }
    }

    private fun probeWebViewUiReady(onResult: (Boolean) -> Unit) {
        val js = """
            (function () {
              try {
                var rs = String(document.readyState || "");
                var mv = document.querySelector(".mobile-view");
                var topbar = document.getElementById("topbar");
                var connect = document.querySelector("[data-connect-toggle], .connect-btn, [data-action='connect']");
                var serverLabel = document.querySelector("[data-current-server], [data-server-name], .serverLabel, #currentServerName");
                var bodyH = (document.body && document.body.getBoundingClientRect) ? document.body.getBoundingClientRect().height : 0;
                var fontsReady = !document.fonts || document.fonts.status === "loaded";
                var ok = (rs === "complete" || rs === "interactive")
                  && !!mv && !!topbar && !!connect
                  && bodyH > 300
                  && fontsReady;
                return JSON.stringify({ ok: !!ok, readyState: rs, bodyH: bodyH });
              } catch (e) {
                return JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e || "") });
              }
            })();
        """.trimIndent()
        webView.evaluateJavascript(js) { raw ->
            val parsed = runCatching {
                val text = raw.orEmpty().trim().removePrefix("\"").removeSuffix("\"")
                    .replace("\\\\", "\\").replace("\\\"", "\"")
                JSONObject(text)
            }.getOrNull()
            onResult(parsed?.optBoolean("ok", false) == true)
        }
    }

    private fun hideNativePreloader() {
        if (preloaderHideInProgress) return
        clearNativePreloaderFallbackTimer()
        if (nativePreloader.visibility != View.VISIBLE) return
        preloaderHideInProgress = true
        preloaderHideRequested = false

        cancelNativePreloaderAnimations()
        nativePreloader.animate().cancel()
        nativePreloader.animate()
            .alpha(0f)
            .setDuration(180L)
            .setInterpolator(AccelerateDecelerateInterpolator())
            .setListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    nativePreloader.visibility = View.GONE
                    nativePreloader.alpha = 1f
                    preloaderHideInProgress = false
                    appReadyAtMs = 0L
                    nativePreloader.animate().setListener(null)
                }
            })
            .start()
    }

    private fun showNativePreloaderFallback(message: String) {
        if (nativePreloader.visibility != View.VISIBLE) {
            showNativePreloader("fallback")
        }
        nativePreloaderFallbackText.text = message
        nativePreloaderFallback.visibility = View.VISIBLE
    }

    private fun scheduleNativePreloaderFallback() {
        clearNativePreloaderFallbackTimer()
        val task = Runnable {
            if (!appReadyReceived) {
                showNativePreloaderFallback("Loading takes longer than usual. Retry or continue.")
            }
        }
        nativePreloaderFallbackRunnable = task
        nativePreloader.postDelayed(task, 25_000L)
    }

    private fun clearNativePreloaderFallbackTimer() {
        nativePreloaderFallbackRunnable?.let { nativePreloader.removeCallbacks(it) }
        nativePreloaderFallbackRunnable = null
    }

    private fun cancelNativePreloaderAnimations() {
        nativePreloaderIntroAnimator?.cancel()
        nativePreloaderLoopAnimator?.cancel()
        nativePreloaderIntroAnimator = null
        nativePreloaderLoopAnimator = null
        nativePreloaderWhite.alpha = 1f
        nativePreloaderBlue.alpha = 1f
        nativePreloaderBlue.scaleX = 1f
        nativePreloaderBlue.scaleY = 1f
        nativePreloaderBlue.translationX = 0f
        nativePreloaderBlue.translationY = 0f
    }

    private fun startNativePreloaderAnimation() {
        cancelNativePreloaderAnimations()
        nativePreloaderWhite.alpha = 1f
        nativePreloaderBlue.alpha = 1f
        nativePreloaderBlue.post {
            val containerWidth = nativePreloaderContent.width.toFloat().coerceAtLeast(1f)
            val containerHeight = nativePreloaderContent.height.toFloat().coerceAtLeast(1f)
            val initX = containerWidth * (43.19f / 63.07f)
            val initY = containerHeight * (42.87f / 62.76f)
            val initSizeW = containerWidth * (19.88f / 63.07f)
            val initSizeH = containerHeight * (19.88f / 62.76f)

            nativePreloaderBlue.layoutParams = nativePreloaderBlue.layoutParams.apply {
                width = containerWidth.toInt().coerceAtLeast(1)
                height = containerHeight.toInt().coerceAtLeast(1)
            }
            nativePreloaderBlue.requestLayout()

            val initialScaleX = (initSizeW / containerWidth).coerceIn(0.01f, 1f)
            val initialScaleY = (initSizeH / containerHeight).coerceIn(0.01f, 1f)

            nativePreloaderBlue.pivotX = 0f
            nativePreloaderBlue.pivotY = 0f
            nativePreloaderBlue.scaleX = initialScaleX
            nativePreloaderBlue.scaleY = initialScaleY
            nativePreloaderBlue.translationX = initX
            nativePreloaderBlue.translationY = initY

            val whiteFade = ObjectAnimator.ofFloat(nativePreloaderWhite, View.ALPHA, 1f, 0f).apply {
                duration = 600L
                startDelay = 800L
                interpolator = AccelerateDecelerateInterpolator()
            }
            val morphScaleX = ObjectAnimator.ofFloat(nativePreloaderBlue, View.SCALE_X, initialScaleX, 1f).apply {
                duration = 800L
                startDelay = 1100L
                interpolator = AccelerateDecelerateInterpolator()
            }
            val morphScaleY = ObjectAnimator.ofFloat(nativePreloaderBlue, View.SCALE_Y, initialScaleY, 1f).apply {
                duration = 800L
                startDelay = 1100L
                interpolator = AccelerateDecelerateInterpolator()
            }
            val morphX = ObjectAnimator.ofFloat(nativePreloaderBlue, View.TRANSLATION_X, initX, 0f).apply {
                duration = 800L
                startDelay = 1100L
                interpolator = AccelerateDecelerateInterpolator()
            }
            val morphY = ObjectAnimator.ofFloat(nativePreloaderBlue, View.TRANSLATION_Y, initY, 0f).apply {
                duration = 800L
                startDelay = 1100L
                interpolator = AccelerateDecelerateInterpolator()
            }

            nativePreloaderIntroAnimator = AnimatorSet().apply {
                playTogether(whiteFade, morphScaleX, morphScaleY, morphX, morphY)
                addListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) {
                        startNativePreloaderLoopAnimation()
                    }
                })
                start()
            }
        }
    }

    private fun startNativePreloaderLoopAnimation() {
        val height = nativePreloaderBlue.height.toFloat().coerceAtLeast(1f)
        nativePreloaderBlue.pivotX = 0f
        nativePreloaderBlue.pivotY = 0f
        nativePreloaderBlue.translationY = 0f
        nativePreloaderBlue.scaleY = 1f
        runNativePreloaderLoopCycle(height)
    }

    private fun runNativePreloaderLoopCycle(height: Float) {
        val collapseScale = ObjectAnimator.ofFloat(nativePreloaderBlue, View.SCALE_Y, 1f, 0f).apply {
            duration = 700L
            interpolator = AccelerateDecelerateInterpolator()
        }
        val collapseMove = ObjectAnimator.ofFloat(nativePreloaderBlue, View.TRANSLATION_Y, 0f, height).apply {
            duration = 700L
            interpolator = AccelerateDecelerateInterpolator()
        }
        val appearScale = ObjectAnimator.ofFloat(nativePreloaderBlue, View.SCALE_Y, 0f, 1f).apply {
            duration = 700L
            interpolator = AccelerateDecelerateInterpolator()
        }
        val appearMove = ObjectAnimator.ofFloat(nativePreloaderBlue, View.TRANSLATION_Y, height, 0f).apply {
            duration = 700L
            interpolator = AccelerateDecelerateInterpolator()
        }
        val collapse = AnimatorSet().apply { playTogether(collapseScale, collapseMove) }
        val appear = AnimatorSet().apply { playTogether(appearScale, appearMove) }
        nativePreloaderLoopAnimator = AnimatorSet().apply {
            playSequentially(collapse, appear)
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (nativePreloader.visibility == View.VISIBLE && !preloaderHideInProgress) {
                        runNativePreloaderLoopCycle(height)
                    }
                }
            })
            start()
        }
    }

    private inner class AndroidReadyBridge {
        @JavascriptInterface
        fun appReady() {
            runOnUiThread {
                if (!appReadyReceived) {
                    appReadyReceived = true
                    appReadyAtMs = SystemClock.uptimeMillis()
                    requestHideNativePreloaderWhenStable()
                }
            }
        }
    }

    private fun handleNavigation(uri: Uri): Boolean {
        val url = uri.toString()
        val isAppAssetsHost = uri.host.equals(APP_ASSETS_HOST, ignoreCase = true)
        return when {
            (isAppAssetsHost && uri.path.equals("/payment.html", ignoreCase = true)) -> {
                handlePaymentPageOpen(uri)
                true
            }
            url.startsWith(ASSET_PREFIX) -> false
            isAppAssetsHost -> false
            url.startsWith(runtimeWebRoot.toURI().toString()) -> false
            uri.scheme.equals("http", true) || uri.scheme.equals("https", true) -> {
                openExternalUrl(url)
                true
            }
            else -> true
        }
    }

    private fun ensureRuntimeWebAssetsAndGetAppUrl(): String? {
        return runCatching {
            val marker = File(runtimeWebRoot, ".ok")
            val apkFile = File(applicationInfo.sourceDir)
            val apkStamp = "${apkFile.length()}_${apkFile.lastModified()}"
            val markerStamp = if (marker.exists()) marker.readText(Charsets.UTF_8).trim() else ""
            if (markerStamp != apkStamp) {
                extractWebAssetsFromApk(runtimeWebRoot)
                marker.parentFile?.mkdirs()
                marker.writeText(apkStamp, Charsets.UTF_8)
            }
            val appFile = File(runtimeWebRoot, "ui-app/app_live.html")
            if (!appFile.exists()) return null
            appFile.toURI().toString()
        }.onFailure {
            Log.e(TAG_WEBVIEW, "ensureRuntimeWebAssetsAndGetAppUrl failed: ${it.message}", it)
        }.getOrNull()
    }

    private fun extractWebAssetsFromApk(outRoot: File) {
        if (outRoot.exists()) {
            outRoot.deleteRecursively()
        }
        outRoot.mkdirs()

        val apkPath = applicationInfo.sourceDir
        ZipFile(apkPath).use { zip ->
            val entries = zip.entries()
            while (entries.hasMoreElements()) {
                val entry = entries.nextElement()
                val name = entry.name
                if (!name.startsWith("assets/web/")) continue
                val relative = name.removePrefix("assets/web/")
                if (relative.isBlank()) continue
                val outFile = File(outRoot, relative)
                if (entry.isDirectory) {
                    outFile.mkdirs()
                    continue
                }
                outFile.parentFile?.mkdirs()
                zip.getInputStream(entry).use { input ->
                    FileOutputStream(outFile).use { output ->
                        input.copyTo(output)
                    }
                }
            }
        }
    }

    private fun openExternalUrl(url: String): Boolean {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return false
        val scheme = uri.scheme?.lowercase().orEmpty()
        if (scheme != "http" && scheme != "https") return false
        return runCatching {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        }.getOrElse {
            Log.e(TAG_WEBVIEW, "Failed to open external URL: $url", it)
            false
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
            val intent = Intent(this, ZNetVpnService::class.java).apply {
                action = ZNetVpnService.ACTION_START
                putExtra(ZNetVpnService.EXTRA_CONFIG_TEXT, pendingStartConfig)
                putExtra(ZNetVpnService.EXTRA_REMARK, pendingRemark)
                putExtra(ZNetVpnService.EXTRA_XRAY_SHA256, pendingXraySha)
            }
            ContextCompat.startForegroundService(this, intent)
        }.onFailure { throwable ->
            Log.e(TAG_BRIDGE, "Failed to start VPN service", throwable)
            emitEvent(
                JSONObject()
                    .put("type", "vpn.error")
                    .put("message", throwable.message ?: "unknown error")
            )
        }
    }

    private fun emitEvent(detail: JSONObject) {
        val payload = detail.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('znet:event',{detail:$payload}));",
                null
            )
        }
    }

    private fun recoverFromRendererGone() {
        runOnUiThread {
            runCatching {
                val restartIntent = Intent(this, WebUiActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    action = intent?.action
                    data = intent?.data
                    putExtras(intent ?: Intent())
                }
                finish()
                startActivity(restartIntent)
            }.onFailure {
                Log.e(TAG_WEBVIEW, "recoverFromRendererGone failed: ${it.message}", it)
            }
        }
    }

    private fun navigateToConnectionScreen() {
        val js = """
            (function () {
              try {
                document.body.classList.remove("no-scroll");
                if (document.documentElement) {
                  document.documentElement.classList.remove("no-scroll");
                }
                var navbar = document.querySelector(".navbar");
                if (navbar) {
                  navbar.classList.remove("is-settings-picker-mode");
                }
                var settingsDropdown = document.getElementById("editPanelServerDropdown");
                if (settingsDropdown) {
                  settingsDropdown.classList.remove("is-open");
                  settingsDropdown.removeAttribute("data-picker-content");
                }
                var settingsPanel = document.getElementById("editPanelServerPickerPanel");
                if (settingsPanel) {
                  settingsPanel.setAttribute("aria-hidden", "true");
                  settingsPanel.classList.remove("is-settings-detached");
                  settingsPanel.classList.remove("is-profile-detached");
                  settingsPanel.style.removeProperty("left");
                  settingsPanel.style.removeProperty("right");
                  settingsPanel.style.removeProperty("height");
                }
                var settingsBackdrop = document.querySelector("#editPanelServerDropdown [data-server-picker-backdrop]");
                if (settingsBackdrop) {
                  settingsBackdrop.setAttribute("aria-hidden", "true");
                  settingsBackdrop.classList.remove("is-settings-detached");
                  settingsBackdrop.classList.remove("is-profile-detached");
                }
                window.location.hash = "#connection";
                if (window.history && typeof window.history.replaceState === "function") {
                  window.history.replaceState(null, "", "#connection");
                }
                var navBtn = document.querySelector(".navbar [data-nav='connection']");
                if (navBtn && typeof navBtn.click === "function") {
                  navBtn.click();
                }
                var swiperHost = document.querySelector(".content-Panel");
                var swiper = swiperHost && swiperHost.swiper;
                if (swiper && typeof swiper.slideTo === "function") {
                  var screens = Array.prototype.slice.call(document.querySelectorAll(".swiperTrack .screen[data-screen]"));
                  var connectionIndex = screens.findIndex(function (node) {
                    return String(node && node.getAttribute("data-screen") || "").trim().toLowerCase() === "connection";
                  });
                  if (connectionIndex < 0) {
                    connectionIndex = 0;
                  }
                  swiper.slideTo(connectionIndex, 0, false);
                }
              } catch (e) {}
            })();
        """.trimIndent()
        webView.post {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun scheduleNavigateToConnectionScreen() {
        if (!forceOpenConnectionScreen) return
        val delays = longArrayOf(0L, 120L, 320L, 700L, 1300L)
        delays.forEach { delay ->
            webView.postDelayed({
                if (!forceOpenConnectionScreen) return@postDelayed
                navigateToConnectionScreen()
                connectionNavAttempts += 1
                if (connectionNavAttempts >= delays.size) {
                    forceOpenConnectionScreen = false
                    connectionNavAttempts = 0
                }
            }, delay)
        }
    }

    companion object {
        private const val TAG_WEBVIEW = "ZNET_WEBVIEW"
        private const val TAG_WEBVIEW_CONSOLE = "ZNET_WEB_CONSOLE"
        private const val TAG_BRIDGE = "ZNET_BRIDGE"
        private const val ASSET_PREFIX = "file:///android_asset/"
        private const val APP_ASSETS_HOST = "appassets.androidplatform.net"
        private const val ASSET_WEB_BASE_URL = "file:///android_asset/web/"
        private const val WEB_APP_URL_BASE = "https://appassets.androidplatform.net/assets/web/ui-app/app_live.html"
        private const val WEB_APP_URL = WEB_APP_URL_BASE + "?v=8"
        private const val ERROR_CODE_FILE_NOT_FOUND = -14
    }

    private fun handleIncomingIntent(incoming: Intent?) {
        if (incoming == null) return
        Log.d(TAG_WEBVIEW, "handleIncomingIntent action=${incoming.action} data=${incoming.data}")
        if (incoming.getBooleanExtra(VpnQuickTileService.EXTRA_FROM_QS_TILE, false)
            || incoming.getStringExtra(VpnQuickTileService.EXTRA_OPEN_SCREEN).orEmpty().equals("connection", ignoreCase = true)
            || incoming.action.equals(Intent.ACTION_MAIN, ignoreCase = true)
            || incoming.action.equals("android.service.quicksettings.action.QS_TILE_PREFERENCES", ignoreCase = true)
        ) {
            forceOpenConnectionScreen = true
            connectionNavAttempts = 0
            scheduleNavigateToConnectionScreen()
        }
        val data = incoming.data ?: return
        if (!data.scheme.equals("znet", ignoreCase = true)) return
        val host = data.host.orEmpty().lowercase()
        val path = data.path.orEmpty().lowercase()
        if (host == "payment" || path.contains("payment")) {
            emitEvent(
                JSONObject()
                .put("type", "paymentSuccess")
                .put("payload", JSONObject().put("url", data.toString()))
            )
            webView.postDelayed({
                bridge.request(
                    JSONObject()
                        .put("id", "deeplink_refresh")
                        .put("method", "profile.sync")
                        .put("params", JSONObject())
                        .toString()
                )
            }, 2_000)
        } else {
            emitEvent(
                JSONObject()
                    .put("type", "app.deepLink")
                    .put("payload", JSONObject().put("url", data.toString()))
            )
        }
    }

    private fun handlePaymentPageOpen(uri: Uri) {
        val plan = uri.getQueryParameter("period")
            ?: uri.getQueryParameter("plan")
            ?: "1"
        val source = uri.getQueryParameter("source") ?: "payment-page"
        val response = backendApi.createPaymentOrNull(
            plan = plan,
            returnUrl = "znet://payment/success?plan=$plan",
            source = source
        )
        val paymentUrl = listOf(
            response?.optString("paymentUrl"),
            response?.optString("url"),
            response?.optString("redirectUrl"),
            response?.optString("payUrl"),
            response?.optJSONObject("data")?.optString("url"),
        ).firstOrNull { !it.isNullOrBlank() }.orEmpty()
        if (paymentUrl.isBlank()) {
            Toast.makeText(this, "Payment URL is unavailable", Toast.LENGTH_SHORT).show()
            return
        }
        openExternalUrl(paymentUrl)
    }
}
