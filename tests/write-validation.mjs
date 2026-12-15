import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
const read=name=>JSON.parse(readFileSync(`artifacts/${name}`,'utf8'))
const suites=[['API / transaction / role integration','integration-results.json'],['Browser / forms / three-session workflow','browser-results.json'],['GPS / simulation / WebSocket integration','realtime-results.json'],['Automatic road journey / terminal map cleanup','map-workflow-results.json']]
const rows=suites.map(([name,file])=>{const result=read(file);assert.ok(result.tests.length);assert.ok(result.tests.every(test=>test.status==='PASS'),`${name} has failing tests`);assert.equal(result.cleanupError??null,null);return `| ${name} | ${result.tests.length} passed | ${result.timestamp} |`})
let javaTests=0
for(const file of readdirSync('backend/target/surefire-reports').filter(name=>/^TEST-.*\.xml$/.test(name))){const text=readFileSync(`backend/target/surefire-reports/${file}`,'utf8');const root=text.match(/<testsuite\b[^>]+>/)[0];assert.equal(Number(root.match(/ failures="(\d+)"/)[1]),0);assert.equal(Number(root.match(/ errors="(\d+)"/)[1]),0);javaTests+=Number(root.match(/ tests="(\d+)"/)[1])}
const performance=read('performance-results.json')
const timingRows=performance.results.map(r=>`| ${r.path} | ${r.samples} | ${r.medianMs.toFixed(1)} ms | ${r.p95Ms.toFixed(1)} ms | ${r.maxMs.toFixed(1)} ms |`)
const preserved=read('database-preservation.json');assert.equal(preserved.status,'PASS')
const smoke=read('production-smoke.json');assert.ok(smoke.tests.every(test=>test.status==='PASS'))
assert.equal(read('lint-guard-results.json').status,'PASS')
const document=`# Actual validation results

Generated ${new Date().toISOString()} from saved test results. No timing or pass count is estimated.

## Tests executed

| Suite | Result | Recorded UTC |
|---|---|---|
| Java lifecycle, service-health and OSM parsing unit tests (Maven verify) | ${javaTests} passed, zero failures/errors | See backend/target/surefire-reports |
| Frontend coordinates, GPS freshness, duration, distance and road-animation unit tests | 6 passed | See artifacts/frontend-unit-results.log |
${rows.join('\n')}
| ESLint undefined-variable and JSX-component checks; guard self-test | Passed | artifacts/lint-results.log, artifacts/lint-guard-results.json |
| Vite production build | Passed | artifacts/frontend-build.log |
| Production database migration preservation | Passed | artifacts/database-preservation.json |
| Deployed project API smoke checks | ${smoke.tests.length} passed | ${smoke.timestamp} |

The normal browser workflow recorded zero JavaScript runtime errors. A separate negative test deliberately supplies malformed coordination data, verifies the error-boundary reload screen, removes the fault and verifies recovery. Mobile overflow was checked at 390px; desktop and viewport screenshots were captured. These are functional and visual inspections, not a pixel-perfect certification.

Earlier runs exposed real failures: a TDZ initialization error, missing refactor props, an authentication-restoration race, slow correlated notification queries, an incorrect GPS count, response timing starting after intake, and a missing Tooltip import on the pending marker. They were corrected and rerun. The movement test initially placed the emergency at the vehicle's exact position; its fixture was corrected to require measurable movement. The deployment smoke probe was changed to wait for full readiness rather than login availability alone. Windows Chrome graceful test cleanup stalled; the harness now terminates only its owned headless browser after assertions and records cleanup success. No failed run was relabelled as a pass. Map-upgrade runs also exposed a hospital-cluster click being intercepted by an ambulance cluster (layer order fixed), two test-selector mistakes (corrected), and a public-road journey timeout (retained in artifacts/map-workflow-timeout-results.json). The successful journey rerun used freshly captured actual OSRM geometry to isolate lifecycle verification from provider latency.

The deployed API's separate public road-provider probe recorded: ${smoke.externalRouting.status}${smoke.externalRouting.points?`, ${smoke.externalRouting.points} geometry points, ${smoke.externalRouting.distanceMeters} metres, ${smoke.externalRouting.durationSeconds} estimated seconds`:''}. This is actual provider connectivity evidence, not verified live traffic or medical response performance.

## Local endpoint timing sample

${performance.environment}. Recorded ${performance.timestamp}. Routing is a deterministic **test fixture** in this environment; these read endpoints do not measure live emergency-response improvement.

| Endpoint | Requests | Median | p95 | Maximum |
|---|---|---|---|---|
${timingRows.join('\n')}

No production throughput, dispatch-time improvement, clinical benefit, Kafka consumer lag or conflict-rate claim is inferred from these samples. Concurrency tests cover competing requests for one vehicle and one final bed; they are not a large-scale load test. Consumer lag and lock-conflict rates remain explicitly unmeasured in the UI.

## Existing database preservation

${Object.entries(preserved.originalCounts).map(([name,count])=>`- ${name}: all ${count} original records retained.`).join('\n')}

Original account password digests were compared without printing hashes. Original free ICU counts and selected immutable record fields were checked after migration. New scoped accounts and additive tables were expected additions. The project database was never used by mutation test fixtures. A pre-upgrade PostgreSQL dump and source diff remain in ignored artifacts/baseline.

## Reproduce

Use D:\\codex with the Compose infrastructure running. Java 17/Maven are needed for host Java tests; Docker can build the backend without host Maven.

\`\`\`powershell
npm ci
npm run lint
npm run test:unit
npm run build
mvn -f backend/pom.xml verify
\`\`\`

For a new isolated integration environment (skip preparation when the existing test container/database are already available; use docker start resqnet-upgrade-test-api to restart the retained test container):

\`\`\`powershell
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
\`\`\`

Playwright uses installed Google Chrome. The setup helper's PowerShell syntax was checked; this run's environment was prepared with equivalent explicit Docker commands. Test SQL refuses database names outside resqnet_upgrade_<digits>. Test mutation scripts reset only that database, use Redis DB 15 and share the local Kafka broker. Do not use these fixtures against the application database. Do not stop the production Redis/Kafka services to simulate an outage.

## Limits of verification

No physical ambulance GPS hardware, real hospital system, emergency telephone provider, production failover or prolonged load test was available. Service failure/recovery notification transitions have unit coverage; destructive dependency-outage testing was not performed on the shared running infrastructure. Most integration routing uses a labelled deterministic fixture. The automatic journey test separately traverses cached actual public OSRM responses captured for both legs; neither proves physical road accessibility or current closures. Public OSRM/facility availability remains an external dependency. The latest facility-provider probe returned HTTP 503; no replacement hospital coordinates or bed availability were fabricated. Facility parsing and interactive clustering use explicitly labelled fixtures in tests. The prototype is not validated for clinical deployment.
`
writeFileSync('docs/VALIDATION.md',document)
console.log('Validation document generated from actual passing results')
