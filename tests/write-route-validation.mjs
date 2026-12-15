import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
const read=name=>JSON.parse(readFileSync(`artifacts/${name}`,'utf8'))
const log=name=>{const bytes=readFileSync(`artifacts/${name}`);return bytes[0]===255&&bytes[1]===254?bytes.toString('utf16le').replace(/^\uFEFF/,''):bytes.toString('utf8')}
const suites=[['Multi-incident route visibility','route-visibility-results.json'],['Existing browser / three-portal regression','browser-results.json'],['Backend authorization and transaction regression','integration-results.json'],['GPS / simulation / STOMP regression','realtime-results.json'],['Cached actual OSRM journey','map-workflow-results.json']]
let total=0
const rows=suites.map(([label,file])=>{const result=read(file);assert.ok(result.tests.length);assert.ok(result.tests.every(t=>t.status==='PASS'),`${file} has failures`);assert.equal(result.cleanupError??null,null);total+=result.tests.length;return `| ${label} | ${result.tests.length} passed | ${result.timestamp} |`})
const unit=log('route-visibility-unit.log'),count=Number(unit.match(/tests (\d+)/)[1]);assert.match(unit,/fail 0/);total+=count
assert.match(log('route-visibility-build.log'),/built in/)
assert.equal(log('route-visibility-lint.log').trim(),'')
const body=`# Route visualization validation

Recorded ${new Date().toISOString()}. ${total} unit and integration checks passed in this run, plus ESLint and the Vite production build. Counts below come from actual saved result files.

## Cause and implementation

The ETA banner read cached OSRM data independently of the Leaflet renderer. The old renderer rejected ASSIGNED and ACCEPTED states, rejected stale GPS, and drew only the current leg. Thus an estimate could be present while no road polyline was rendered. Simulator polling also replaced the incident cache object, dropping the other leg. A combined two-leg promise lost the successful leg if its partner failed.

- useRoadRoutes keeps per-incident requests and both legs, starts planning on allocation, retries failed legs independently and preserves the last usable geometry. DEMO snapshots update the current leg without discarding the other leg. Late responses cannot restore terminated incidents or replace a reassigned hospital route.
- IncidentRoutes renders red approach and purple hospital legs in a dedicated road pane. Planned lines are dashed, moving lines are solid, and arrived legs are subdued. Stale GPS retains a planned view without claiming live travel. State-specific Leaflet keys ensure visual styles and SVG classes change together. HANDOVER_COMPLETED, COMPLETED and CANCELLED have no active route layers.
- FleetMapLayer keeps assigned vehicles unclustered with priority over facility markers. Incident pins have their own higher priority. Icons and hospital plus markers are unchanged.
- MapFocus scrolls the actual map container into view, invalidates its size, then fits the selected vehicle, incident, hospital and loaded road geometry.
- The existing backend scheduler and authorization were preserved: authorized assignment acceptance precedes automatic DEMO departure, pickup waits for the assigned crew and hospital acceptance, and handover/completion remain authorized actions. LIVE tracker positions remain protected.

## Tests executed

| Suite | Actual result | Recorded UTC |
|---|---|---|
| Geometry, GPS and route lifecycle unit tests | ${count} passed, zero failures | artifacts/route-visibility-unit.log |
${rows.join('\n')}
| ESLint | Passed | artifacts/route-visibility-lint.log |
| Production build | Passed | artifacts/route-visibility-build.log |

The multi-incident browser test verifies two independent ASSIGNED cases, red and purple dashed SVG paths, one-leg failure and recovery, stale-GPS visibility, marker identity, focus viewport bounds, ACCEPTED plans, solid EN_ROUTE approaches, simultaneous DEMO movement, authorized pickup, solid TRANSPORTING geometry, selective COMPLETED cleanup, CANCELLED cleanup, and persisted incident/history rows. It recorded zero browser JavaScript errors. The map screenshot was visually inspected with the red and purple paths visible.

## Evidence and reproducibility

- artifacts/routes-assigned-map.png: focused map with planned red and purple legs.
- artifacts/routes-assigned.png and artifacts/routes-transporting.png: browser captures.
- artifacts/route-visibility-results.json: per-check outcomes.
- artifacts/integration-results.json, browser-results.json, realtime-results.json, map-workflow-results.json: regression outcomes.

Use the isolated test API on 8082 and Vite on 5174, with tests/routing-fixture.mjs running. Run suites sequentially because they reset the same disposable test database:

\`\`\`powershell
npm run test:unit
npm run test:routes
npm run test:browser
npm run test:api
npm run test:realtime
# Requires captured actual OSRM responses; see DEMONSTRATION.md.
node tests/map-workflow.integration.mjs
\`\`\`

Test SQL refuses database names outside resqnet_upgrade_<digits>. The application database, records and history were not reset. No schema changes or backend deployment were required. No changes were pushed to GitHub.

## Limits and failed runs

The multi-incident test uses an explicitly labelled deterministic road fixture. A separate full journey uses actual OSRM responses captured previously for both legs, isolating lifecycle correctness from external-provider latency. Neither is physical ambulance or live-traffic validation.

Earlier runs exposed a vertical-SVG visibility assertion (changed to stroke/viewport checks), a focus selector choosing the other incident (scoped by incident), and Leaflet retaining the initial path class during mode changes (fixed with state-specific keys). Regression navigation also timed out while waiting for external tile resources; it now waits for DOM readiness and then actual application controls. One real-geometry run was interrupted by another test resetting the shared test database; that failed result was retained and the suites were rerun sequentially. No failed run was relabelled as a pass. Archived failures remain in ignored artifacts/ files.
`
writeFileSync('docs/ROUTE_VISIBILITY_VALIDATION.md',body)
console.log(`${total} actual checks passed; route validation document written`)
