package com.example.v2raylitetest

import android.content.Context
import android.os.Build
import android.telephony.TelephonyManager

object DeviceOperatorResolver {

    data class OperatorInfo(
        val rawName: String,
        val normalizedCode: String,
    )

    fun resolve(context: Context): OperatorInfo {
        val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        val raw = buildList {
            add(tm?.networkOperatorName)
            add(tm?.simOperatorName)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                add(tm?.simCarrierIdName?.toString())
            }
        }.firstNotNullOfOrNull {
            val v = it?.trim().orEmpty()
            if (v.isBlank()) null else v
        }.orEmpty()

        return OperatorInfo(
            rawName = raw,
            normalizedCode = normalize(raw)
        )
    }

    fun normalize(value: String?): String {
        val normalized = value.orEmpty()
            .trim()
            .lowercase()
            .replace('ё', 'е')
            .replace(Regex("[^a-zа-я0-9]+"), "")
        return when (normalized) {
            "mts", "мтс" -> "mts"
            "megafon", "megaphone", "мегафон" -> "megaphone"
            "beeline", "билайн" -> "beeline"
            "t2", "tele2", "теле2", "т2" -> "t2"
            else -> ""
        }
    }
}
