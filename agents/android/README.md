# Kosh agent for Android

Kotlin, Jetpack Compose, WorkManager. Minimum Android 8.0 (API 26), target API 35.

## Status

**Compiled and tested on the Android 15 framework; not yet tested on physical devices.** On 7 December 2026, with the official Android SDK (platform 35, build-tools 34.0.0), `assembleDebug` and `assembleRelease` (R8 minified) build with no warnings. `app/src/test/.../AgentContractTest.kt` runs the agent's real `Collector` and `ApiClient` under Robolectric (Android 15): the report matches the server's strict telemetry contract, categories without consent are left out, and the app enrolls with a dashboard code, sends a report the server accepts, and unenrolls against a running Kosh server. It has not run on an emulator or a phone yet: test on real devices before release (list below).

## Build

1. Open this folder in Android Studio Ladybug (2024.2) or newer. Let it create the Gradle wrapper and sync.
2. Run the `app` configuration on an emulator. Debug builds use `http://10.0.2.2:4000` (your computer's port 4000 from inside the emulator). Because release builds forbid plain HTTP, a debug build pointing at a non-local server needs `-PKOSH_API_BASE=https://…`.
3. In the dashboard choose Add device, Android, and enter the code in the app.

Release: `./gradlew bundleRelease -PKOSH_API_BASE=https://app.example.in`, then sign and upload to Play.

Debug builds allow plain HTTP only to `10.0.2.2` (the emulator's address for your computer), through `app/src/debug/res/xml/network_security_config.xml`. Release builds allow HTTPS only.

## Tests

```sh
./gradlew testDebugUnitTest
```

The contract tests always run. The server test runs when you point it at a running server and a fresh Android code from the dashboard (codes last 15 minutes):

```sh
KOSH_TEST_API=http://127.0.0.1:4000 KOSH_TEST_CODE=ABCD2345 ./gradlew testDebugUnitTest
```

## What it does

| File | Job |
| --- | --- |
| `MainActivity.kt` | Code entry, consent choices, status screen, disconnect |
| `Collector.kt` | Health, installed apps with sensitive permissions, usage per day |
| `TelemetryWorker.kt` | Every 15 minutes: fetch consents, collect only those, send; stops if the owner removed the device |
| `StatusNotification.kt` | Ongoing notification naming who receives the data |
| `TokenStore.kt` | Device token encrypted with an Android Keystore AES-256-GCM key |
| `ApiClient.kt` | Agent API calls |

It never reads messages, notification contents, screen contents, files, location or another app's storage, and it does not use accessibility or notification-listener services.

## Permissions

| Permission | Why | Play requirement |
| --- | --- | --- |
| `INTERNET`, `ACCESS_NETWORK_STATE` | Send reports | None |
| `POST_NOTIFICATIONS` | The ongoing status notification | Runtime prompt (Android 13+) |
| `PACKAGE_USAGE_STATS` | Usage time and app sizes; the user enables it in Settings | Declare and disclose |
| `QUERY_ALL_PACKAGES` | Full app inventory | Play Console declaration; if refused, delete it from the manifest and the launcher-app `<queries>` fallback still works |

## Test before release

- Android 8, 10, 12, 13, 14 and 15; at least one Samsung and one Xiaomi device (aggressive battery management delays WorkManager)
- Enroll, deny Usage Access, grant it later
- Turn categories off in the dashboard and confirm the next report omits them
- Remove the device in the dashboard and confirm the app returns to the code screen and the notification disappears
- Battery use over 24 hours stays under 2%
