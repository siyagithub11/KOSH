package app.kosh.agent

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Minimal client for the Kosh agent API (see docs/API.md, "Agent API"). */
class ApiClient(private val base: String = BuildConfig.API_BASE) {

    class ApiException(val status: Int, val code: String, message: String) : IOException(message)

    data class EnrollResult(val deviceId: String, val token: String, val reportsTo: String)
    data class AgentConfig(val paused: Boolean, val consents: Map<String, Boolean>, val reportsTo: String, val checkInMinutes: Int)

    fun enroll(code: String, name: String, consents: Map<String, Boolean>, info: DeviceInfo): EnrollResult {
        val body = JSONObject()
            .put("code", code.trim().uppercase())
            .put("platform", "android")
            .put("name", name)
            .put("manufacturer", info.manufacturer)
            .put("model", info.model)
            .put("osVersion", info.osVersion)
            .put("agentVersion", BuildConfig.VERSION_NAME)
            .put("consents", JSONObject(consents))
        val r = call("POST", "/api/v1/agent/enroll", body, token = null)
        return EnrollResult(r.getString("deviceId"), r.getString("deviceToken"), r.getString("reportsTo"))
    }

    fun config(token: String): AgentConfig {
        val r = call("GET", "/api/v1/agent/config", null, token)
        val c = r.getJSONObject("consents")
        return AgentConfig(
            paused = r.getBoolean("paused"),
            consents = c.keys().asSequence().associateWith { c.getBoolean(it) },
            reportsTo = r.getString("reportsTo"),
            checkInMinutes = r.optInt("checkInMinutes", 15),
        )
    }

    fun sendTelemetry(token: String, report: JSONObject): JSONObject =
        call("POST", "/api/v1/agent/telemetry", report, token)

    fun unenroll(token: String) {
        call("POST", "/api/v1/agent/unenroll", JSONObject(), token)
    }

    private fun call(method: String, path: String, body: JSONObject?, token: String?): JSONObject {
        val conn = (URL(base + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 30_000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "Kosh-Android/${BuildConfig.VERSION_NAME}")
            token?.let { setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
        }
        try {
            body?.let { b -> conn.outputStream.use { it.write(b.toString().toByteArray(Charsets.UTF_8)) } }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            val json = if (text.isBlank()) JSONObject() else JSONObject(text)
            if (status !in 200..299) {
                val err = json.optJSONObject("error")
                throw ApiException(status, err?.optString("code") ?: "http_$status", err?.optString("message") ?: "Request failed ($status)")
            }
            return json
        } finally {
            conn.disconnect()
        }
    }
}
