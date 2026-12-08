# Agent contract fixtures

Sample payloads shaped exactly as the Android (`Collector.kt`, `ApiClient.kt`) and Windows
(`Collectors.cs`, `Worker.cs`, `Program.cs`) agents build them. `server/test/contract.test.ts`
validates them against the server's strict schemas and sends them through the real API, so a
renamed field in either agent or the server fails the build.

If you change what an agent sends, update its fixture in the same commit.
