package com.example.v2raylitetest

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

class ConfigRepository(private val context: Context) {
    private val configFile = File(context.filesDir, CONFIG_FILE_NAME)

    data class Fingerprint(
        val path: String,
        val size: Long,
        val lastModified: Long,
        val sha256: String
    )

    fun ensureDefault(): String {
        if (!configFile.exists()) {
            writeAtomic(DEFAULT_YAML)
        }
        val text = read()
        if (!isYamlValid(text)) {
            writeAtomic(DEFAULT_YAML)
            return DEFAULT_YAML
        }
        return text
    }

    fun read(): String {
        return configFile.readText(StandardCharsets.UTF_8)
    }

    fun readOrDefault(): String {
        if (!configFile.exists()) {
            return ensureDefault()
        }
        val text = read()
        return if (isYamlValid(text)) text else ensureDefault()
    }

    fun isYamlValid(text: String): Boolean {
        val normalized = text.trim()
        if (normalized.isEmpty()) return false
        if (!normalized.contains("tunnel:")) return false
        if (!normalized.contains("socks5:")) return false
        return true
    }

    fun writeAtomic(text: String) {
        val parent = configFile.parentFile
        if (parent != null && !parent.exists()) {
            parent.mkdirs()
        }

        val temp = File(configFile.absolutePath + ".tmp")
        FileOutputStream(temp).use { out ->
            val bytes = text.toByteArray(StandardCharsets.UTF_8)
            out.write(bytes)
            out.flush()
            runCatching { out.fd.sync() }
        }

        if (!temp.renameTo(configFile)) {
            temp.copyTo(configFile, overwrite = true)
            temp.delete()
        }

        runCatching {
            FileOutputStream(configFile, true).use { out ->
                out.fd.sync()
            }
        }
    }

    fun fingerprint(): Fingerprint {
        if (!configFile.exists()) {
            ensureDefault()
        }
        return fingerprintFile(configFile)
    }

    fun fingerprintFile(file: File): Fingerprint {
        val bytes = if (file.exists()) file.readBytes() else ByteArray(0)
        return Fingerprint(
            path = file.absolutePath,
            size = if (file.exists()) file.length() else 0L,
            lastModified = if (file.exists()) file.lastModified() else 0L,
            sha256 = sha256(bytes)
        )
    }

    private fun sha256(bytes: ByteArray): String {
        val md = MessageDigest.getInstance("SHA-256")
        val digest = md.digest(bytes)
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            sb.append(String.format("%02x", b))
        }
        return sb.toString()
    }

    companion object {
        const val CONFIG_FILE_NAME = "hev_tun.yaml"

        val DEFAULT_YAML: String = """
            ---
            tunnel:
              name: tun0
              mtu: 1500
              ipv4: 10.0.0.2/32
              ipv6: 'fc00::1'
            socks5:
              address: 127.0.0.1
              port: 10808
              udp: udp
            dns:
              - 1.1.1.1
              - 8.8.8.8
            misc:
              log-level: info
              log-file: stderr
            ---
        """.trimIndent()
    }
}
