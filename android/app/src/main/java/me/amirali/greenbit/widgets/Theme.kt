package me.amirali.greenbit.widgets

import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color
import androidx.glance.color.ColorProvider
import androidx.glance.material3.ColorProviders

/** Greenbit's colours (src/styles/global.css), following the system's light/dark setting. */
object Palette {
    val light = lightColorScheme(
        primary = Color(0xFF2A7F52), onPrimary = Color.White, primaryContainer = Color(0xFFE3F2E8), onPrimaryContainer = Color(0xFF1C5E3D),
        background = Color(0xFFF6F3EC), onBackground = Color(0xFF1E2B23),
        surface = Color(0xFFFFFFFF), onSurface = Color(0xFF1E2B23), surfaceVariant = Color(0xFFEFEAE0), onSurfaceVariant = Color(0xFF5B6A60),
        outline = Color(0xFFE2DBCD), error = Color(0xFFB5475B), secondary = Color(0xFFF4BE4F),
    )
    val dark = darkColorScheme(
        primary = Color(0xFF5CC283), onPrimary = Color(0xFF0C1A12), primaryContainer = Color(0xFF1E3A2A), onPrimaryContainer = Color(0xFF7FD3A0),
        background = Color(0xFF111A15), onBackground = Color(0xFFE6EFE8),
        surface = Color(0xFF18241D), onSurface = Color(0xFFE6EFE8), surfaceVariant = Color(0xFF1F2E25), onSurfaceVariant = Color(0xFF9DB0A3),
        outline = Color(0xFF2B3D32), error = Color(0xFFEF8A9C), secondary = Color(0xFFF4BE4F),
    )
    val glance = ColorProviders(light = light, dark = dark)

    fun priority(p: Int) = when (p) {
        1 -> ColorProvider(Color(0xFFD1453B), Color(0xFFFF7066))
        2 -> ColorProvider(Color(0xFFC66F0A), Color(0xFFFF9A14))
        3 -> ColorProvider(Color(0xFF2F6FD0), Color(0xFF5297FF))
        else -> ColorProvider(Color(0xFF8A8F8C), Color(0xFF9AA49E))
    }

    /** The 12% wash inside a p1–p3 checkbox, as in the app. */
    fun priorityWash(p: Int) = when (p) {
        1 -> ColorProvider(Color(0x1FD1453B), Color(0x1FFF7066))
        2 -> ColorProvider(Color(0x1FC66F0A), Color(0x1FFF9A14))
        3 -> ColorProvider(Color(0x1F2F6FD0), Color(0x1F5297FF))
        else -> ColorProvider(Color(0x00000000), Color(0x00000000))
    }

    fun tier(t: String) = when (t) {
        "minimum" -> ColorProvider(Color(0xFF56AD6A), Color(0xFF3F9A5A))
        "target" -> ColorProvider(Color(0xFFD9668E), Color(0xFFC75683))
        "stretch" -> ColorProvider(Color(0xFFE2A41F), Color(0xFFE2A41F))
        else -> ColorProvider(Color(0xFF9FD0AE), Color(0xFF2F5A3A))
    }

    val overdue = ColorProvider(Color(0xFFB5475B), Color(0xFFEF8A9C))
    val today = ColorProvider(Color(0xFF2A7F52), Color(0xFF5CC283))

    fun hex(s: String?): Color? = s?.removePrefix("#")?.takeIf { it.length == 6 }?.toLongOrNull(16)?.let { Color(0xFF000000 or it) }
}

/** Plant stage as a symbol (Glance can't draw the app's SVG plants). */
fun plantSymbol(stage: String, wilting: Boolean) = if (wilting) "🥀" else when (stage) {
    "bloom" -> "🌸"
    "bud" -> "🌿"
    "sprout" -> "🌱"
    else -> "🌰"
}
