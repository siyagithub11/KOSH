package app.kosh.agent

import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Runs the agent's real collection and API code on the Android 15 framework (Robolectric).
 *
 * The first test checks the report against the server's strict telemetry contract
 * (server/src/lib/schemas.ts). The second talks to a running Kosh server when
 * KOSH_TEST_API and KOSH_TEST_CODE are set (see agents/android/README.md); otherwise it is skipped.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AgentContractTest {
    private val context get() = ApplicationProvider.getApplicationContext<android.content.Context>()
    private val all = mapOf("apps" to true, "usage" to true, "security" to false)

    private val topKeys = setOf("collectedAt", "agentVersion", "osVersion", "osBuild", "health", "security", "apps", "usage")
    private val healthKeys = setOf(
        "batteryPercent", "charging", "batteryHealthPercent", "batteryTempC", "batteryCycleCount", "storage", "memory",
        "cpu", "uptimeSeconds", "lastBootAt", "networkType", "screenLockSet", "securityPatch",
    )
    private val appKeys = setOf("key", "name", "publisher", "version", "installedAt", "updatedAt", "sizeBytes", "isSystem", "startsAtLogin", "permissions")
    private val usageKeys = setOf("appKey", "day", "foregroundSeconds", "launches", "lastUsedAt")
    private val iso = Regex("""^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$""")

    private fun keys(o: JSONObject) = o.keys().asSequence().toSet()
    private fun objects(a: JSONArray) = (0 until a.length()).map { a.getJSONObject(it) }

    @Test
    fun reportMatchesServerContract() {
        val r = Collector(context).report(all)
        assertTrue("unexpected top-level fields: ${keys(r) - topKeys}", topKeys.containsAll(keys(r)))
        assertTrue(r.getString("collectedAt").matches(iso))
        assertTrue(r.getString("agentVersion").length <= 40)

        val h = r.getJSONObject("health")
        assertTrue("unexpected health fields: ${keys(h) - healthKeys}", healthKeys.containsAll(keys(h)))
        val storage = h.getJSONArray("storage")
        assertTrue(storage.length() in 1..32)
        objects(storage).forEach { assertEquals(setOf("label", "totalBytes", "usedBytes"), keys(it)) }
        assertEquals(setOf("totalBytes", "availableBytes"), keys(h.getJSONObject("memory")))
        assertTrue(h.getLong("uptimeSeconds") >= 0)
        assertTrue(h.getString("networkType") in setOf("wifi", "cellular", "ethernet", "none", "other"))

        r.optJSONArray("apps")?.let { apps ->
            objects(apps).forEach { a ->
                assertTrue("unexpected app fields: ${keys(a) - appKeys}", appKeys.containsAll(keys(a)))
                assertTrue(a.getString("installedAt").matches(iso))
                val perms = a.getJSONArray("permissions")
                (0 until perms.length()).forEach { assertTrue(perms.getString(it) in Collector.SENSITIVE.keys) }
            }
        }
        r.optJSONArray("usage")?.let { usage ->
            objects(usage).forEach { u ->
                assertTrue(usageKeys.containsAll(keys(u)))
                assertTrue(u.getInt("foregroundSeconds") in 0..86_400)
            }
        }
    }

    @Test
    fun reportLeavesOutCategoriesWithoutConsent() {
        val r = Collector(context).report(mapOf("apps" to false, "usage" to false, "security" to false))
        assertEquals(setOf("collectedAt", "agentVersion", "osVersion", "osBuild", "health"), keys(r))
    }

    @Test
    fun enrollReportAndUnenrollAgainstRealServer() {
        val base = System.getenv("KOSH_TEST_API")
        val code = System.getenv("KOSH_TEST_CODE")
        assumeTrue("KOSH_TEST_API and KOSH_TEST_CODE not set", !base.isNullOrBlank() && !code.isNullOrBlank())

        val collector = Collector(context)
        val api = ApiClient(base!!)
        val enrolled = api.enroll(code!!, "Robolectric phone", all, collector.deviceInfo())
        assertTrue(enrolled.token.isNotBlank())

        val cfg = api.config(enrolled.token)
        assertEquals(false, cfg.paused)
        assertEquals(true, cfg.consents["apps"])

        val res = api.sendTelemetry(enrolled.token, collector.report(cfg.consents))
        assertEquals(true, res.getBoolean("accepted"))
        val stored = res.getJSONArray("stored")
        assertTrue((0 until stored.length()).map { stored.getString(it) }.containsAll(listOf("health", "apps")))

        api.unenroll(enrolled.token)
        val after = runCatching { api.config(enrolled.token) }.exceptionOrNull()
        assertTrue("token must stop working after unenroll", after is ApiClient.ApiException && after.status == 401)
    }
}
