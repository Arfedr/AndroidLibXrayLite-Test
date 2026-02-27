package com.example.v2raylitetest.webview

import android.content.Context
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.nio.charset.StandardCharsets

class WebAppAssetLoader(
    private val context: Context,
    private val pageDataProvider: () -> JSONObject,
) {

    val loader: WebViewAssetLoader = WebViewAssetLoader.Builder()
        .setDomain(DOMAIN)
        .addPathHandler("/assets/", PrefixAssetPathHandler(context, "webapp/assets/"))
        .addPathHandler("/resources/", PrefixAssetPathHandler(context, "webapp/resources/"))
        .addPathHandler("/", RootPathHandler(context, pageDataProvider))
        .build()

    private class PrefixAssetPathHandler(
        private val context: Context,
        private val base: String,
    ) : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse? {
            val normalized = path.removePrefix("/")
            val fullPath = "$base$normalized"
            return runCatching {
                val bytes = context.assets.open(fullPath).use { it.readBytes() }
                WebResourceResponse(
                    guessMimeType(fullPath),
                    "utf-8",
                    ByteArrayInputStream(bytes)
                )
            }.getOrNull()
        }
    }

    private class RootPathHandler(
        private val context: Context,
        private val pageDataProvider: () -> JSONObject,
    ) : WebViewAssetLoader.PathHandler {

        override fun handle(path: String): WebResourceResponse? {
            val normalized = path.removePrefix("/")
            return when (normalized) {
                "", "app.html", "index.html" -> htmlResponse(processTemplate(loadAsset("webapp/app.html")))
                "app.css" -> assetResponse("text/css", loadAsset("webapp/assets/app.css"))
                "app.js" -> assetResponse("application/javascript", loadAsset("webapp/assets/app.js"))
                "app-manifest.json" -> assetResponse("application/json", loadAsset("webapp/app-manifest.json"))
                else -> null
            }
        }

        private fun processTemplate(rawHtml: String): String {
            val version = System.currentTimeMillis().toString()
            return rawHtml
                .replace(Regex("\\{% if turnstile_site_key %}.*?\\{% endif %}", setOf(RegexOption.DOT_MATCHES_ALL)), "")
                .replace("{{ assets_base_url }}", "")
                .replace("{{ asset_version }}", version)
                .replace("{{ page_data.userId }}", "0")
                .replace("{{ page_data.platform }}", "android")
                .replace("{{ page_data | tojson }}", pageDataProvider().toString())
                .replace(Regex("\\{\\{\\s*site_pricing\\.months_text\\[\"[0-9]+\"\\]\\s*}}"), "—")
                .replace(Regex("\\{\\{[^}]+}}"), "")
                .replace(Regex("\\{%[^%]+%}"), "")
        }

        private fun loadAsset(path: String): String {
            return context.assets.open(path).bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
        }

        private fun htmlResponse(body: String): WebResourceResponse =
            WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(body.toByteArray(StandardCharsets.UTF_8)))

        private fun assetResponse(mimeType: String, body: String): WebResourceResponse =
            WebResourceResponse(mimeType, "utf-8", ByteArrayInputStream(body.toByteArray(StandardCharsets.UTF_8)))
    }

    companion object {
        private fun guessMimeType(path: String): String {
            return when {
                path.endsWith(".css") -> "text/css"
                path.endsWith(".js") -> "application/javascript"
                path.endsWith(".json") -> "application/json"
                path.endsWith(".svg") -> "image/svg+xml"
                path.endsWith(".png") -> "image/png"
                path.endsWith(".jpg") || path.endsWith(".jpeg") -> "image/jpeg"
                path.endsWith(".webp") -> "image/webp"
                path.endsWith(".ico") -> "image/x-icon"
                path.endsWith(".woff2") -> "font/woff2"
                path.endsWith(".woff") -> "font/woff"
                path.endsWith(".ttf") -> "font/ttf"
                path.endsWith(".otf") -> "font/otf"
                else -> "application/octet-stream"
            }
        }

        const val DOMAIN = "app.local"
        const val START_URL = "https://app.local/"
    }
}
