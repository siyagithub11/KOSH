package app.kosh.agent

import android.app.ActivityManager
import android.app.AppOpsManager
import android.app.KeyguardManager
import android.app.usage.StorageStatsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.Process
import android.os.StatFs
import android.os.SystemClock
import android.os.storage.StorageManager
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

data class DeviceInfo(val manufacturer: String, val model: String, val osVersion: String)

/**
 * Reads device metadata through public Android APIs only. It never reads messages, notifications,
 * screen contents, files or another app's storage. Field names match the server's telemetry contract
 * exactly; the server rejects any field it does not expect.
 */
class Collector(private val context: Context) {

    fun deviceInfo() = DeviceInfo(
        manufacturer = Build.MANUFACTURER.replaceFirstChar { it.uppercase() },
        model = Build.MODEL,
        osVersion = "Android ${Build.VERSION.RELEASE}",
    )

    fun hasUsageAccess(): Boolean {
        val ops = context.getSystemService(AppOpsManager::class.java)
        val mode = if (Build.VERSION.SDK_INT >= 29) {
            ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        } else {
            @Suppress("DEPRECATION")
            ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    /** Builds one telemetry report containing only the categories in [consents]. */
    fun report(consents: Map<String, Boolean>): JSONObject {
        val r = JSONObject()
            .put("collectedAt", Instant.now().toString())
            .put("agentVersion", BuildConfig.VERSION_NAME)
            .put("osVersion", "Android ${Build.VERSION.RELEASE}")
            .put("osBuild", Build.DISPLAY.take(100))
            .put("health", health())
        if (consents["apps"] == true) r.put("apps", apps())
        if (consents["usage"] == true && hasUsageAccess()) r.put("usage", usage(days = 7))
        return r
    }

    fun health(): JSONObject {
        val h = JSONObject()
        val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        if (battery != null) {
            val level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
            if (level >= 0 && scale > 0) h.put("batteryPercent", level * 100.0 / scale)
            val status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
            h.put("charging", status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL)
            val temp = battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
            if (temp != Int.MIN_VALUE) h.put("batteryTempC", temp / 10.0)
            if (Build.VERSION.SDK_INT >= 34) {
                val cycles = battery.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, -1)
                if (cycles >= 0) h.put("batteryCycleCount", cycles)
            }
        }

        val stat = StatFs(Environment.getDataDirectory().path)
        h.put("storage", JSONArray().put(JSONObject()
            .put("label", "Internal storage")
            .put("totalBytes", stat.totalBytes)
            .put("usedBytes", stat.totalBytes - stat.availableBytes)))

        val mem = ActivityManager.MemoryInfo().also { context.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }
        h.put("memory", JSONObject().put("totalBytes", mem.totalMem).put("availableBytes", mem.availMem))
        h.put("uptimeSeconds", SystemClock.elapsedRealtime() / 1000)

        val cm = context.getSystemService(ConnectivityManager::class.java)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        h.put("networkType", when {
            caps == null -> "none"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "other"
        })
        h.put("screenLockSet", context.getSystemService(KeyguardManager::class.java).isDeviceSecure)
        Build.VERSION.SECURITY_PATCH.takeIf { it.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) }?.let { h.put("securityPatch", it) }
        return h
    }

    fun apps(): JSONArray {
        val pm = context.packageManager
        val packages: List<PackageInfo> = if (Build.VERSION.SDK_INT >= 33) {
            pm.getInstalledPackages(PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong()))
        } else {
            @Suppress("DEPRECATION") pm.getInstalledPackages(PackageManager.GET_PERMISSIONS)
        }
        val sizes = if (hasUsageAccess()) context.getSystemService(StorageStatsManager::class.java) else null
        val out = JSONArray()
        for (p in packages) {
            val ai = p.applicationInfo ?: continue
            val isSystem = (ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0 && (ai.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0
            val o = JSONObject()
                .put("key", p.packageName)
                .put("name", pm.getApplicationLabel(ai).toString().take(300).ifBlank { p.packageName })
                .put("isSystem", isSystem)
                .put("installedAt", Instant.ofEpochMilli(p.firstInstallTime).toString())
                .put("updatedAt", Instant.ofEpochMilli(p.lastUpdateTime).toString())
                .put("permissions", JSONArray(grantedSensitive(p)))
            p.versionName?.take(100)?.let { o.put("version", it) }
            sizes?.let { ssm ->
                runCatching { ssm.queryStatsForPackage(StorageManager.UUID_DEFAULT, p.packageName, Process.myUserHandle()) }
                    .getOrNull()?.let { s -> o.put("sizeBytes", s.appBytes + s.dataBytes + s.cacheBytes) }
            }
            out.put(o)
            if (out.length() >= 5000) break
        }
        return out
    }

    private fun grantedSensitive(p: PackageInfo): List<String> {
        val names = p.requestedPermissions ?: return emptyList()
        val flags = p.requestedPermissionsFlags ?: return emptyList()
        val granted = names.indices.filter { flags[it] and PackageInfo.REQUESTED_PERMISSION_GRANTED != 0 }.map { names[it] }.toSet()
        return SENSITIVE.filter { (_, perms) -> perms.any { it in granted } }.keys.toList()
    }

    /** Foreground time per app per local day, from Android's usage events. Needs Usage Access. */
    fun usage(days: Int): JSONArray {
        val usm = context.getSystemService(UsageStatsManager::class.java)
        val zone = ZoneId.systemDefault()
        val start = LocalDate.now(zone).minusDays((days - 1).toLong()).atStartOfDay(zone).toInstant().toEpochMilli()
        val now = System.currentTimeMillis()
        val events = usm.queryEvents(start, now)
        val openSince = HashMap<String, Long>()
        val seconds = HashMap<Pair<String, LocalDate>, Long>()
        val launches = HashMap<Pair<String, LocalDate>, Int>()
        val lastUsed = HashMap<String, Long>()

        fun addInterval(pkg: String, from: Long, to: Long) {
            var a = from
            while (a < to) {
                val day = Instant.ofEpochMilli(a).atZone(zone).toLocalDate()
                val dayEnd = day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
                val b = minOf(to, dayEnd)
                val k = pkg to day
                seconds[k] = (seconds[k] ?: 0) + (b - a) / 1000
                a = b
            }
            lastUsed[pkg] = maxOf(lastUsed[pkg] ?: 0, to)
        }

        val e = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(e)
            when (e.eventType) {
                UsageEvents.Event.ACTIVITY_RESUMED -> { // same value as MOVE_TO_FOREGROUND, so it also works on API 26-28
                    openSince.putIfAbsent(e.packageName, e.timeStamp)
                    val k = e.packageName to Instant.ofEpochMilli(e.timeStamp).atZone(zone).toLocalDate()
                    launches[k] = (launches[k] ?: 0) + 1
                }
                UsageEvents.Event.ACTIVITY_PAUSED -> { // same value as MOVE_TO_BACKGROUND, so it also works on API 26-28
                    openSince.remove(e.packageName)?.let { addInterval(e.packageName, it, e.timeStamp) }
                }
            }
        }
        openSince.forEach { (pkg, since) -> addInterval(pkg, since, now) }

        val out = JSONArray()
        for ((k, secs) in seconds) {
            if (secs <= 0) continue
            out.put(JSONObject()
                .put("appKey", k.first)
                .put("day", k.second.toString())
                .put("foregroundSeconds", minOf(secs, 86_400L))
                .put("launches", launches[k] ?: 0)
                .put("lastUsedAt", lastUsed[k.first]?.let { Instant.ofEpochMilli(it).toString() }))
            if (out.length() >= 5000) break
        }
        return out
    }

    companion object {
        /** Permission groups the dashboard shows, mapped to the Android permissions that grant them. */
        val SENSITIVE: Map<String, List<String>> = linkedMapOf(
            "camera" to listOf("android.permission.CAMERA"),
            "microphone" to listOf("android.permission.RECORD_AUDIO"),
            "location" to listOf("android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_BACKGROUND_LOCATION"),
            "contacts" to listOf("android.permission.READ_CONTACTS"),
            "sms" to listOf("android.permission.READ_SMS", "android.permission.RECEIVE_SMS", "android.permission.SEND_SMS"),
            "call_log" to listOf("android.permission.READ_CALL_LOG"),
            "phone" to listOf("android.permission.CALL_PHONE", "android.permission.READ_PHONE_STATE"),
            "storage" to listOf("android.permission.READ_EXTERNAL_STORAGE", "android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO"),
            "body_sensors" to listOf("android.permission.BODY_SENSORS"),
        )
    }
}
