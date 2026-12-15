# Implementation record

## Scope preserved

The repository at D:\codex was upgraded incrementally. The submitted report and research paper were not edited. React, Vite, Tailwind, Leaflet/CARTO, Spring Boot, PostgreSQL, Flyway, Redis, Kafka, STOMP and Docker Compose remain in place. The original stylesheet, visual theme, navigation, map and card layouts are retained. New workflow controls use the existing glass-card styling. Desktop and 390px mobile screenshots were captured; no pixel-perfect comparison is claimed because maps and clocks are dynamic.

## Eight-phase work

| Phase | Implementation | Verification |
|---|---|---|
| 1. Baseline | Inspected source, dependencies, migrations, Compose, authentication and running services; saved SQL dump and existing diff under ignored artifacts | Existing Maven and Vite builds, health/login API checks, browser render and mobile check |
| 2. Refactoring/fixes | Split App into constants, API client, hooks, map layers, forms, authentication and portals; fixed TDZ startup error, missing map props, fleet navigation, encoding and completed draft pin | Builds, undefined-variable lint, browser runtime error collection |
| 3. Auth/data | Added scoped resource bindings, dispatcher/system roles, revocable fixed-TTL sessions, protected WebSocket destinations, balanced ICU/general ledgers | Role ownership, credentials, logout, resource isolation and database constraints |
| 4. Allocation/lifecycle | Consistent road-time ranking, labelled fallback, operator specialist/bed/vehicle requirements, atomic reservations, full human-confirmed state machine | Duplicate/concurrent dispatch, final ICU, stale GPS, cancellation, rejection, reassignment and full lifecycle |
| 5. Portal integration | Receiving acceptance/rejection, owned readiness/capacity controls, paramedic acceptance/departure/pickup/arrival, hospital handover/discharge and persisted history | Three independent browser sessions completing the same backend case |
| 6. GPS/events | Preserve LIVE tracker positions, authorize devices, show staleness, persist inbox/read state, seven-second alerts, post-commit outbox, personal STOMP events, deduplication and recovery | Tracker validation, simulation isolation, authorized/forbidden subscriptions, revocation, notification expiry and reconnection |
| 7. Validation | Added actual dependency probes and unmeasured labels; repeatable unit/API/browser/realtime tests; isolated-database safety guard; sampled endpoint timings | See VALIDATION.md for final measured results and test limitations |
| 8. Demonstration | Resolved README's conflict text; added environment example, API reference, exact startup and three-session demonstration instructions | Documentation commands checked against this workspace and running stack |

## Principal files

- `src/App.jsx`: orchestration and existing application shell; `src/main.jsx`: existing React mount.
- `src/components/`: extracted DispatcherDashboard, HospitalPortal, ParamedicPortal, TelemetryPortal, IncidentForm, AuthenticationModal, MapLayers, markers, DashboardCards and TrackerEnrollment; new WorkflowPanel, NotificationInbox and RecommendationPreview.
- `src/hooks/useCoordination.js`, `useLiveUpdates.js`: scoped REST synchronization, cleanup and personal event stream.
- `src/services/api.js`, `src/utils/geo.js`, `src/constants/config.js`: request errors/session expiry, coordinate/freshness helpers, configuration.
- Backend `ResourceAccess.java`, `LocalDemoAccounts.java`, `IncidentLifecycle.java`, `WorkflowService.java`, `CoordinationController.java`: scoped identities and transactional case coordination.
- `IncidentReportController.java`: persistent intake and confirmed allocation, retaining original intake time.
- `CommittedEvents.java`: durable post-commit coordination-event outbox; `GpsNotifications.java`: scoped stale-GPS notices.
- `SocketSessions.java`, `WebSocketConfiguration.java`: session revocation and destination authorization.
- `ResqnetApplication.java`, `DemoSimulationService.java`, `RoadRoutingService.java`, `MedicalFacilityService.java`, `SystemMeasurements.java`: existing services extended with ownership, simulation isolation, consistent ranking and dependency measurements.
- `backend/src/test/`, `tests/`, `eslint.config.js`: test and static-check tooling.
- `backend/pom.xml`, `package.json`/lock, `docker-compose.yml`, `application.yml`, `vite.config.js`, `.gitignore`, `.env.example`: build/configuration changes.

Some backend service classes remain alongside ResqnetApplication for compatibility; this is an incremental refactor, not a complete rewrite.

## Migrations

- V7: persistent intake reports (already present in the working tree at baseline).
- V8: resource bindings, role expansion, lifecycle status constraint, reservation ledger, history, notifications and event outbox. Legacy active dispatches receive pending reservation records; their existing free ICU counts are not silently reduced again. Unknown historic clinical arrival times are not invented.
- V9: operator ICU/general/specialist/advanced-support requirements and balanced general-bed capacity within physical total.

V1-V6 were not rewritten. No project database was dropped or truncated. Test fixture resets are confined to a separate database whose name is validated before SQL runs. Existing account passwords are insert-only and not reset at startup.

## Correctness and security fixes

- Removed a startup TDZ error and undefined map references discovered by actual browser checks.
- Corrected `filter(isGpsFresh)` passing an array index as a timestamp; the fleet count now uses current time.
- Response timing starts at saved intake rather than delayed vehicle assignment.
- Hospital reassignment preserves previously confirmed transport state and updates the destination route; simulation pauses transport until the replacement hospital accepts.
- Completion does not discharge the patient automatically. Reserved and occupied capacity are separate and enforced by database constraints.
- Protected operations are enforced on the backend by role and owned resource; hiding a button is not the security boundary.
- Unassigned emergency intake is restricted to dispatch operators; hospitals and crews receive case-specific information after assignment.
- Unexpected render failures show an explicit reload screen; recovery requests current backend state.
- Tracker credentials are hashed, issued to administrators, hidden by default and excluded from ordinary events/logs.
- Logout/expiry revokes REST and existing WebSocket access; Redis outages fail authentication closed.
- Coordination events are read from committed outbox rows. Delivery is at least once; clients deduplicate stable IDs. GPS broadcasts occur after their database update commits.
- Corrected slow correlated notification recipient queries after integration testing exposed contention.

## Remaining boundaries

No claim is made that all possible bugs are eliminated or that this prototype is clinically certified. There is no verified hospital/ambulance operator feed, live traffic guarantee, emergency-call integration, multi-node Redlock quorum, Kafka consumer pipeline, distributed WebSocket broker, automated failover or production load certification. REST polling recovers current state if WebSocket delivery is missed. Transient GPS broadcasts are not durably replayed. Scoped demo-account creation is explicitly local-only. Before real deployment, patient-data governance, identity management, clinical/operator validation, provider contracts and operational reliability need separate work.

No GitHub push or new commit was performed.

## Map and automatic road journey upgrade

DemoSimulationService automatically departs accepted demo assignments, moves along OSRM vertices using capped elapsed time and configurable speed, records scene/hospital arrival through WorkflowService, and waits for human pickup/handover. Conditional DEMO updates and a locked source recheck prevent automatic arrival or movement from taking over LIVE GPS. Completed/cancelled movement caches are discarded. Scoped crew/hospital telemetry supplements the dispatcher fleet stream.

The React map renders one pending pin per report, clears successful intake drafts, removes terminal incident markers and routes, and consumes acknowledged lifecycle events immediately. Backend records remain in history. Only the moving leg is drawn; road vertices are preserved during marker animation. Dispatch banners provide focus on the assigned unit, scene and destination, with remaining road distance and ETA.

OSM facilities load on debounced viewport changes at usable city zooms; clustered red plus markers expand on click. OSM IDs and nearby named duplicates are suppressed. Popups expose mapped names and addresses and explicitly state that directory capacity is unverified and not enrolled for allocation. Existing registered synthetic destinations remain labelled demonstration locations. The directory cannot reserve beds or become eligible through a name match. A shared Redis request budget prevents refresh from bypassing limits, and fresh/stale caches preserve results during provider outages. Invalid provider payloads cannot become cached empty directories.

No database migrations, record deletions, report/paper edits, or GitHub pushes were needed for this upgrade.
