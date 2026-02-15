package com.example.v2raylitetest

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets

class ProfileRepository(context: Context) {

    data class Profile(
        val id: String,
        val name: String,
        val raw: String,
        val group: String = "",
        val source: String = ""
    )

    private val file = File(context.filesDir, "profiles.json")

    fun load(): MutableList<Profile> {
        if (!file.exists()) return mutableListOf()
        val text = runCatching { file.readText(StandardCharsets.UTF_8) }.getOrDefault("[]")
        val arr = runCatching { JSONArray(text) }.getOrDefault(JSONArray())
        val list = mutableListOf<Profile>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id")
            val name = o.optString("name")
            val raw = o.optString("raw")
            if (id.isBlank() || raw.isBlank()) continue
            list.add(
                Profile(
                    id = id,
                    name = if (name.isBlank()) "Profile ${i + 1}" else name,
                    raw = raw,
                    group = o.optString("group"),
                    source = o.optString("source")
                )
            )
        }
        return list
    }

    fun save(profiles: List<Profile>) {
        val arr = JSONArray()
        profiles.forEach { p ->
            arr.put(
                JSONObject().apply {
                    put("id", p.id)
                    put("name", p.name)
                    put("raw", p.raw)
                    put("group", p.group)
                    put("source", p.source)
                }
            )
        }
        writeAtomic(arr.toString())
    }

    private fun writeAtomic(text: String) {
        val tmp = File(file.absolutePath + ".tmp")
        val bytes = text.toByteArray(StandardCharsets.UTF_8)
        FileOutputStream(tmp).use { fos ->
            fos.write(bytes)
            fos.flush()
            runCatching { fos.fd.sync() }
        }
        if (!tmp.renameTo(file)) {
            tmp.copyTo(file, overwrite = true)
            tmp.delete()
        }
        runCatching {
            FileOutputStream(file, true).use { fos ->
                fos.fd.sync()
            }
        }
    }
}
