package app.kosh.agent

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

private val KoshColors = lightColorScheme(
    primary = Color(0xFF1D4ED8), onPrimary = Color.White,
    background = Color(0xFFF6F7F9), surface = Color.White,
    onBackground = Color(0xFF0F172A), onSurface = Color(0xFF0F172A),
    secondary = Color(0xFF475569), error = Color(0xFFB91C1C),
)
private val Muted = Color(0xFF475569)
private val InfoBg = Color(0xFFEFF4FF)
private val InfoInk = Color(0xFF1E3A8A)

class MainActivity : ComponentActivity() {
    private val notifPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        StatusNotification.show(this, TokenStore(this))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = KoshColors) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    AgentApp(
                        requestNotifications = {
                            if (Build.VERSION.SDK_INT >= 33) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                        },
                        openUsageSettings = { startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) },
                    )
                }
            }
        }
    }
}

private enum class Step { Code, Consent, Status }

@Composable
private fun AgentApp(requestNotifications: () -> Unit, openUsageSettings: () -> Unit) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val store = remember { TokenStore(ctx) }
    val collector = remember { Collector(ctx) }
    val scope = rememberCoroutineScope()

    var step by remember { mutableStateOf(if (store.load() != null) Step.Status else Step.Code) }
    var code by remember { mutableStateOf("") }
    var name by remember { mutableStateOf(collector.deviceInfo().let { "${it.manufacturer} ${it.model}" }) }
    var apps by remember { mutableStateOf(true) }
    var usage by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableStateOf(0) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        when (step) {
            Step.Code -> {
                StepLabel("Step 1 of 2")
                Heading("Connect this phone to your Kosh account")
                Text("In the Kosh dashboard, choose Add device, then Android, and enter the 8-character code here.", color = Muted)
                OutlinedTextField(
                    value = code, onValueChange = { code = it.filter(Char::isLetterOrDigit).uppercase().take(8) },
                    label = { Text("Code from the dashboard") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = name, onValueChange = { name = it.take(80) },
                    label = { Text("Name for this phone") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                error?.let { ErrorText(it) }
                PrimaryButton("Continue", enabled = code.length == 8 && name.isNotBlank()) { error = null; step = Step.Consent }
            }

            Step.Consent -> {
                StepLabel("Step 2 of 2")
                Heading("Choose what this phone shares")
                InfoBox("Data goes only to the account that created the code. You'll see its email on the next screen.")
                Card {
                    Column(Modifier.padding(horizontal = 16.dp)) {
                        ConsentRow("Device health", "Battery, storage, memory, Android version. Needed for the dashboard.", checked = true, enabled = false) {}
                        ConsentRow("Installed apps", "Names, versions, sizes, and which apps hold camera, microphone or location access.", apps, true) { apps = it }
                        ConsentRow("App usage time", "Minutes per app per day. Needs Android's Usage access setting.", usage, true) { usage = it }
                    }
                }
                Text("You'll always see a Kosh notification while it runs. Kosh never reads messages, notifications, your screen or your location. You can change this or uninstall at any time.", color = Muted, fontSize = 14.sp)
                error?.let { ErrorText(it) }
                PrimaryButton(if (busy) "Connecting…" else "Agree and connect", enabled = !busy) {
                    busy = true; error = null
                    scope.launch {
                        try {
                            val r = withContext(Dispatchers.IO) {
                                ApiClient().enroll(code, name.trim(), mapOf("apps" to apps, "usage" to usage, "security" to false), collector.deviceInfo())
                            }
                            store.save(TokenStore.Enrollment(r.deviceId, r.token, r.reportsTo))
                            store.consents = buildSet { add("health"); if (apps) add("apps"); if (usage) add("usage") }
                            TelemetryWorker.schedule(ctx)
                            TelemetryWorker.runNow(ctx)
                            requestNotifications()
                            StatusNotification.show(ctx, store)
                            step = Step.Status
                            if (usage && !collector.hasUsageAccess()) openUsageSettings()
                        } catch (e: ApiClient.ApiException) {
                            error = e.message
                            if (e.code == "invalid_code" || e.code == "wrong_platform") step = Step.Code
                        } catch (e: Exception) {
                            error = "Could not reach Kosh. Check your internet connection and try again."
                        } finally { busy = false }
                    }
                }
                TextButton(onClick = { step = Step.Code }, modifier = Modifier.heightIn(min = 44.dp)) { Text("Back") }
            }

            Step.Status -> StatusScreen(store, collector, refresh, openUsageSettings,
                onSendNow = { TelemetryWorker.runNow(ctx); refresh++ },
                onDisconnected = { step = Step.Code; code = "" })
        }
    }
}

@Composable
private fun StatusScreen(
    store: TokenStore, collector: Collector, refresh: Int, openUsageSettings: () -> Unit,
    onSendNow: () -> Unit, onDisconnected: () -> Unit,
) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val e = store.load() ?: return onDisconnected()
    var confirm by remember { mutableStateOf(false) }
    var usageGranted by remember { mutableStateOf(collector.hasUsageAccess()) }
    LaunchedEffect(refresh) { usageGranted = collector.hasUsageAccess() }

    Heading(if (store.paused) "Kosh is paused" else "Kosh is active")
    InfoBox("This phone reports only to ${e.reportsTo}. Not your account? Disconnect below.")
    Card {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Sharing", fontWeight = FontWeight.SemiBold)
            val labels = mapOf("health" to "Device health", "apps" to "Installed apps", "usage" to "App usage time")
            labels.forEach { (k, v) -> Text("$v: ${if (k in store.consents) "on" else "off"}", color = Muted) }
            Text("Change these in the Kosh dashboard, under this device's What it shares tab.", color = Muted, fontSize = 13.sp)
        }
    }
    if ("usage" in store.consents && !usageGranted) {
        InfoBox("App usage time is on, but Android's Usage access is off for Kosh, so no usage is sent.")
        OutlinedButton(onClick = openUsageSettings, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Open Usage access settings") }
    }
    val last = store.lastReportAt
    Text(if (last > 0) "Last report: ${DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(last))}" else "First report is on its way.", color = Muted)
    store.lastError?.let { ErrorText(it) }
    OutlinedButton(onClick = onSendNow, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Send a report now") }
    OutlinedButton(onClick = { confirm = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Disconnect this phone", color = Color(0xFFB91C1C)) }

    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Disconnect this phone?") },
            text = { Text("Kosh stops reporting and deletes this phone and its data from ${e.reportsTo}'s dashboard.") },
            confirmButton = {
                TextButton(onClick = {
                    confirm = false
                    scope.launch {
                        withContext(Dispatchers.IO) { runCatching { ApiClient().unenroll(e.token) } }
                        TelemetryWorker.cancel(ctx)
                        store.clear()
                        StatusNotification.cancel(ctx)
                        onDisconnected()
                    }
                }) { Text("Disconnect") }
            },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Cancel") } },
        )
    }
}

@Composable private fun StepLabel(t: String) = Text(t, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
@Composable private fun Heading(t: String) = Text(t, fontSize = 26.sp, fontWeight = FontWeight.SemiBold, lineHeight = 31.sp)
@Composable private fun ErrorText(t: String) = Text(t, color = MaterialTheme.colorScheme.error)

@Composable
private fun InfoBox(t: String) {
    Surface(color = InfoBg, shape = MaterialTheme.shapes.medium) {
        Text(t, color = InfoInk, modifier = Modifier.padding(14.dp), fontSize = 14.sp)
    }
}

@Composable
private fun PrimaryButton(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(onClick = onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text(label, fontSize = 16.sp) }
}

@Composable
private fun ConsentRow(title: String, hint: String, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 14.dp).semantics(mergeDescendants = true) { role = Role.Switch },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            Text(hint, color = Muted, fontSize = 13.sp)
        }
        Spacer(Modifier.padding(6.dp))
        Switch(checked = checked, onCheckedChange = if (enabled) onChange else null, enabled = enabled)
    }
}
