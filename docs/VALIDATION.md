# Actual validation results

### Response-median correction

Read-only inspection identified 10 cancelled Bengaluru cases with recorded response durations between 107,594 and 347,088 seconds. Those old cases were included in the dashboard median after a demo reset. The corrected read-only query excludes cancelled cases and scopes demo results to incidents created since the last reset. At inspection it returned one eligible arrival with a median of 42.939194 seconds. Historical measurements were not edited. Frontend lint/build and backend Maven packaging with tests skipped passed; no new test suite was run for this correction.

### Clear-current-incidents addition

The dispatcher demo-reset addition was packaged successfully with Maven tests skipped, and frontend ESLint and Vite build passed. No reset was invoked against existing user cases and no new runtime test suite was run for this addition. The earlier 58-check result below describes the preceding routing change, not the reset endpoint. A database dump was saved before deployment of additive migration V10.

Latest verification: see **Latest route and receiving-policy verification** below (December 15, 2026): 58 checks passed. Earlier runs, including the former manual hospital-acceptance policy, are retained as historical evidence.

Generated 2026-12-13T14:47:55.067Z from saved test results. No timing or pass count is estimated.

## Tests executed

| Suite | Result | Recorded UTC |
|---|---|---|
| Java lifecycle, service-health and OSM parsing unit tests (Maven verify) | 11 passed, zero failures/errors | See backend/target/surefire-reports |
| Frontend coordinates, GPS freshness, duration, distance and road-animation unit tests | 6 passed | See artifacts/frontend-unit-results.log |
| API / transaction / role integration | 28 passed | 2026-12-13T14:19:20.195Z |
| Browser / forms / three-session workflow | 13 passed | 2026-12-13T14:22:51.081Z |
| GPS / simulation / WebSocket integration | 10 passed | 2026-12-13T14:23:23.391Z |
| Automatic road journey / terminal map cleanup | 8 passed | 2026-12-13T14:45:22.412Z |
| ESLint undefined-variable and JSX-component checks; guard self-test | Passed | artifacts/lint-results.log, artifacts/lint-guard-results.json |
| Vite production build | Passed | artifacts/frontend-build.log |
| Production database migration preservation | Passed | artifacts/database-preservation.json |
| Deployed project API smoke checks | 6 passed | 2026-12-13T14:47:17.732Z |

The normal browser workflow recorded zero JavaScript runtime errors. A separate negative test deliberately supplies malformed coordination data, verifies the error-boundary reload screen, removes the fault and verifies recovery. Mobile overflow was checked at 390px; desktop and viewport screenshots were captured. These are functional and visual inspections, not a pixel-perfect certification.

Earlier runs exposed real failures: a TDZ initialization error, missing refactor props, an authentication-restoration race, slow correlated notification queries, an incorrect GPS count, response timing starting after intake, and a missing Tooltip import on the pending marker. They were corrected and rerun. The movement test initially placed the emergency at the vehicle's exact position; its fixture was corrected to require measurable movement. The deployment smoke probe was changed to wait for full readiness rather than login availability alone. Windows Chrome graceful test cleanup stalled; the harness now terminates only its owned headless browser after assertions and records cleanup success. No failed run was relabelled as a pass. Map-upgrade runs also exposed a hospital-cluster click being intercepted by an ambulance cluster (layer order fixed), two test-selector mistakes (corrected), and a public-road journey timeout (retained in artifacts/map-workflow-timeout-results.json). The successful journey rerun used freshly captured actual OSRM geometry to isolate lifecycle verification from provider latency.

The deployed API's separate public road-provider probe recorded: AVAILABLE, 93 geometry points, 2418.9 metres, 236.4 estimated seconds. This is actual provider connectivity evidence, not verified live traffic or medical response performance.

## Local endpoint timing sample

Local Docker test API, sequential reads, 20 requests per endpoint; not a production benchmark. Recorded 2026-12-13T08:18:38.877Z. Routing is a deterministic **test fixture** in this environment; these read endpoints do not measure live emergency-response improvement.

| Endpoint | Requests | Median | p95 | Maximum |
|---|---|---|---|---|
| /actuator/health | 20 | 19.2 ms | 32.9 ms | 178.2 ms |
| /api/zones/Bengaluru/bootstrap | 20 | 28.2 ms | 35.7 ms | 37.4 ms |

No production throughput, dispatch-time improvement, clinical benefit, Kafka consumer lag or conflict-rate claim is inferred from these samples. Concurrency tests cover competing requests for one vehicle and one final bed; they are not a large-scale load test. Consumer lag and lock-conflict rates remain explicitly unmeasured in the UI.

## Existing database preservation

- hospital: all 96 original records retained.
- ambulance: all 392 original records retained.
- incident: all 31 original records retained.
- app_user: all 492 original records retained.
- incident_report: all 9 original records retained.

Original account password digests were compared without printing hashes. Original free ICU counts and selected immutable record fields were checked after migration. New scoped accounts and additive tables were expected additions. The project database was never used by mutation test fixtures. A pre-upgrade PostgreSQL dump and source diff remain in ignored artifacts/baseline.

## Reproduce

Use D:\codex with the Compose infrastructure running. Java 17/Maven are needed for host Java tests; Docker can build the backend without host Maven.

```powershell
npm ci
npm run lint
npm run test:unit
npm run build
mvn -f backend/pom.xml verify
```

For a new isolated integration environment (skip preparation when the existing test container/database are already available; use docker start resqnet-upgrade-test-api to restart the retained test container):

```powershell
powershell -ExecutionPolicy Bypass -File tests/prepare-integration.ps1
# Terminal 1: keep the test-only routing fixture running
node tests/routing-fixture.mjs
# Terminal 2: start the isolated frontend
$env:RESQNET_BACKEND_URL='http://127.0.0.1:8082'
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
# Terminal 3: run sequentially; fixtures must not run concurrently
npm run test:api
npm run test:browser
npm run test:realtime
node tests/performance.mjs
```

Playwright uses installed Google Chrome. The setup helper's PowerShell syntax was checked; this run's environment was prepared with equivalent explicit Docker commands. Test SQL refuses database names outside resqnet_upgrade_<digits>. Test mutation scripts reset only that database, use Redis DB 15 and share the local Kafka broker. Do not use these fixtures against the application database. Do not stop the production Redis/Kafka services to simulate an outage.

## Limits of verification

No physical ambulance GPS hardware, real hospital system, emergency telephone provider, production failover or prolonged load test was available. Service failure/recovery notification transitions have unit coverage; destructive dependency-outage testing was not performed on the shared running infrastructure. Most integration routing uses a labelled deterministic fixture. The automatic journey test separately traverses cached actual public OSRM responses captured for both legs; neither proves physical road accessibility or current closures. Public OSRM/facility availability remains an external dependency. The latest facility-provider probe returned HTTP 503; no replacement hospital coordinates or bed availability were fabricated. Facility parsing and interactive clustering use explicitly labelled fixtures in tests. The prototype is not validated for clinical deployment.
## Demo movement controls — December 15, 2026

`node tests/demo-controls.integration.mjs` passed **7 runtime checks** against the isolated test database, backend on port 8082 and Chrome against Vite on port 5174. Actual results are in `artifacts/demo-controls-results.json`.

Verified LIVE protection; unauthorized and scoped-role rejection; invalid speeds; all requested speed settings stored and shared by the backend; browser acceptance causing movement; browser speed and scene fast-forward; stationary scene arrival; mandatory hospital acceptance before pickup; hospital fast-forward, completion, active route removal, retained lifecycle history and occupied reservation. These controls checks use deterministic routing fixture geometry and do not establish real traffic accuracy. Initial harness runs needed corrections for existing 204/403 responses and the capacity constraint; the final complete run passed.

Maven packaging with tests skipped, frontend ESLint and Vite build passed. A database dump was saved before replacing the local API container. No schema changes or production record deletion were performed. The full existing regression suite was not rerun for this change.

## Latest route and receiving-policy verification — December 15, 2026

This update supersedes the earlier manual hospital-acceptance requirement for transport. Successful allocation automatically confirms its eligible managed-capacity reservation; legacy pending reservations are checked at pickup. DEMO assignment starts movement automatically. LIVE GPS and crew authorization remain unchanged.

Actual final results: **58 checks passed**:

- 28 backend API regressions (`artifacts/integration-results.json`).
- 10 focused browser/API checks (`artifacts/route-flow-results.json`): independent assignments; default selected-route view and all-routes toggle; automatic road movement; speed controls; scene stop; legacy pending-reservation conversion; resource-readiness rejection; pickup without hospital approval; incoming-patient visibility; completion and persisted history. A deliberately delayed second routing request did not stop the first vehicle.
- 8 journey checks (`artifacts/map-workflow-results.json`) using cached real public OSRM geometry with 65 approach vertices: scene and hospital arrival, pickup wait, matching scoped STOMP telemetry, decreasing remainder, terminal cleanup and persisted history. This validates recorded road geometry, not current traffic or live hospital feeds.
- 12 geometry and route-state unit checks.

Maven packaging with tests skipped, ESLint, and Vite production build passed. An initial browser assertion was corrected to wait for the speed POST response before reading the setting; the final run passed. A production database dump was saved before replacing the local API image. No database migration, historical-record deletion, report/paper modification or GitHub push was performed.
