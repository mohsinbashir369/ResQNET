# Examiner demonstration

Use this project's D:\codex workspace. Start Docker Compose and Vite as shown in README. Use three distinct browser profiles so their sessions are separate. Three normal tabs or windows in the same profile share localStorage and therefore share one login. Seeded fleet motion and hospital availability are academic simulation data.

1. **Dispatcher window:** sign in as Dispatcher, `dispatcher / password` (reporting while signed out opens the login). Click a point away from an ambulance marker, or enter latitude `12.9757`, longitude `77.5984`; a vehicle already at the incident correctly needs no approach movement. Select emergency type, triage and operator resource requirements. Submit **Report emergency incident**. The pending emergency remains a red map pin until allocation.
2. Show the top-right notification, which disappears after seven seconds. The pending report remains accessible through the bell. Click it, show the eligible-hospital recommendation and confirm **Allocate nearest available ambulance**.
3. Note the selected unit number and hospital code from **Incident activity and history**. Open separate sessions with `medic-bengaluru-<unit> / password` and `hospital-bengaluru-<hospital-code-lowercase> / password`, selecting the corresponding portal role.
4. **Paramedic:** Accept assignment. In DEMO mode the backend automatically records departure and moves the vehicle along OSRM road geometry. Use **Focus on map** in its dispatch banner to frame the vehicle, incident and destination. In LIVE mode, authorized crew confirm departure and the vehicle tracker supplies positions. Each assignment has its own movement and route; submit a second report to demonstrate simultaneous cases.
5. **Hospital:** Accept incoming case. Show available/reserved/occupied counts. Toggle readiness only for the account's own hospital; controls for other hospitals are disabled and their backend mutations are forbidden.
6. **Paramedic:** Wait for automatic DEMO arrival at scene, then Confirm patient pickup and transport. LIVE crews confirm arrival themselves. The latter is disabled until hospital acceptance. Show the second route leg and estimate; the estimate is not guaranteed live traffic.
7. Wait for automatic DEMO hospital arrival (LIVE crews confirm arrival). **Hospital:** Confirm patient handover. **Paramedic:** Complete assignment. Completed incident routes and incident markers disappear, while the record remains in history. Demo vehicle returns to its hub; live units become available.
8. The patient's bed remains occupied after trip completion. **Hospital:** Confirm discharge and free bed. Show the ledger and chronological activity history, updated in all three sessions without manual refresh.
9. For exception handling, reject a separate incoming case with a reason, then use dispatcher **Find alternative resources**. Or cancel an unused assignment and show its bed reservation released.

## Show the actual backend and database

```powershell
cd D:\codex
docker compose ps
docker compose logs --tail=80 api
docker compose exec postgres psql -U resqnet -d resqnet
```

Read-only SQL inside psql:

```sql
SELECT incident_number,status,ambulance_unit,hospital_code,allocation_method,response_seconds FROM incident ORDER BY created_at DESC LIMIT 10;
SELECT city,code,icu_capacity,icu_beds,reserved_icu,occupied_icu FROM hospital WHERE city='Bengaluru' ORDER BY code;
SELECT incident_id,status,bed_type FROM hospital_reservation ORDER BY created_at DESC LIMIT 10;
SELECT to_status,actor,reason,created_at FROM incident_history ORDER BY created_at DESC LIMIT 20;
SELECT event_type,published_at,attempts FROM event_outbox ORDER BY created_at DESC LIMIT 10;
```

Show WorkflowService.java (state authorization and reservation transaction), ResourceAccess.java (ownership), RoadRoutingService.java (road-time ranking/geometry), DemoSimulationService.java (simulation), CommittedEvents.java (post-commit outbox), and migration files. Kafka and Redis are running services; the UI's telemetry page reports measured connectivity. No fabricated lag, conflict rate or speedup is displayed.

Read-only infrastructure checks, executed successfully during validation:

```powershell
docker compose exec -T redis redis-cli PING
docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:29092 --describe --topic resqnet.events
```

Redis returned PONG. The Kafka topic had three partitions with replication factor one on the local single broker. Show these actual outputs alongside committed outbox timestamps; do not describe this local topology as a highly available cluster.

Do not display Redis session values, app_user password hashes, tracker tokens or your .env to an examiner. Device provisioning is available to the system administrator; real GPS requires a vehicle tracker that can reach an HTTPS deployment.

## Simulation configuration

In the ignored `.env`, use `RESQNET_DEMO_TICK_MS=1000` and `RESQNET_DEMO_SPEED_METERS_PER_SECOND=35` (default accelerated academic demonstration speed). Recreate the API with `docker compose up -d --build api` after changing configuration. Movement speed is bounded to 1?250 metres/second, uses elapsed time and follows road segments. An unavailable road provider pauses movement; no straight-line fallback is used for movement. Arrival does not confirm pickup or handover. LIVE GPS takes precedence permanently until the authenticated tracker changes its source; starting DEMO does not claim a LIVE vehicle.

Real OpenStreetMap hospitals are a directory, with no invented bed counts. Registered seed hospitals are explicitly demonstration destinations with operator-managed simulated resources, and are separate from OSM directory facilities. Only the registered hospital resource ledger participates in allocation. Directory + clusters expand when clicked; move or zoom the map to request the current area. Provider failure is shown while previously loaded markers are retained.

## Reproduce the automatic road-journey test

Use the isolated database/test API and Vite 5174 described in VALIDATION.md. `node tests/capture-osrm.mjs` downloads the two actual public OSRM route responses. With `node tests/routing-fixture.mjs` running, execute `node tests/map-workflow.integration.mjs`. This test uses those cached real geometries to isolate lifecycle correctness from public-provider latency. Other API tests use a labelled synthetic road fixture. Never point mutation tests at the application database. Provider capture must succeed; do not manufacture replacement coordinates.
