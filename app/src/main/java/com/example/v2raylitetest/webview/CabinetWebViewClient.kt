package com.example.v2raylitetest.webview

import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import com.example.v2raylitetest.AppLog

class CabinetWebViewClient(
    private val assetLoader: WebViewAssetLoader,
    private val onPageState: (loading: Boolean, error: String?) -> Unit,
) : WebViewClient() {

    override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
        AppLog.i(TAG, "onPageStarted url=$url")
        onPageState(true, null)
    }

    override fun onPageFinished(view: WebView?, url: String?) {
        AppLog.i(TAG, "onPageFinished url=$url")
        onPageState(false, null)
    }

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val uri = request.url
        AppLog.i(TAG_NET, "request ${request.method} $uri")
        if (uri.host == "app.local") {
            return assetLoader.shouldInterceptRequest(uri)
        }
        if (uri.scheme == "https" || uri.scheme == "http") {
            AppLog.w(TAG_NET, "blocked external request $uri")
            return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), "Blocked by policy".byteInputStream())
        }
        return super.shouldInterceptRequest(view, request)
    }

    override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: android.webkit.WebResourceError,
    ) {
        val message = "error code=${error.errorCode} description=${error.description} url=${request.url}"
        AppLog.e(TAG_RES, message)
        onPageState(false, message)
        super.onReceivedError(view, request, error)
    }

    override fun onReceivedHttpError(
        view: WebView,
        request: WebResourceRequest,
        errorResponse: android.webkit.WebResourceResponse,
    ) {
        val message = "http ${errorResponse.statusCode} ${errorResponse.reasonPhrase} url=${request.url}"
        AppLog.e(TAG_RES, message)
        onPageState(false, message)
        super.onReceivedHttpError(view, request, errorResponse)
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val uri = request.url
        if (uri.host == "app.local") return false
        AppLog.i(TAG_NET, "prevent external navigation $uri")
        return true
    }

    companion object {
        private const val TAG = "CabinetWebView"
        private const val TAG_NET = "CabinetWebViewNet"
        private const val TAG_RES = "CabinetWebViewRes"
    }
}
