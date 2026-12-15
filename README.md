# RESQNET

Academic emergency coordination and ambulance road-routing prototype. The existing React dashboard, hospital portal, paramedic portal, dark glass styling, Leaflet map and technology stack are retained. Work in **D:\codex**; the unrelated D:\RESQNET_Final project is not used.

## Architecture

```mermaid
flowchart LR
  R[React dispatcher / hospital / paramedic] -->|REST and bearer session| A[Spring Boot API]
  A -->|transactions / row locks| P[(PostgreSQL + Flyway)]
  A -->|sessions / short allocation locks| D[(Redis)]
  P --> O[Committed event outbox worker]
  O --> K[Kafka resqnet.events]
  O -->|authorized personal STOMP queue| R
  G[Registered vehicle GPS tracker] -->|hashed device credential| A
  S[Academic movement simulator] --> A
  A --> M[OSRM road graph / OpenStreetMap facilities]
```

PostgreSQL is the authoritative record. A single Redis instance provides sessions and token-checked temporary locks; this is **not a multi-node Redlock deployment**. Database conditional updates and row locks prevent double vehicle and bed allocation. Kafka is a real broker; the committed-event worker produces to it and sends authorized WebSocket notifications. There is no Kafka consumer group in this application; consumer lag is shown as unmeasured.

## Start on Windows

Requirements: Docker Desktop running with Linux containers, Node.js compatible with the installed Vite release (Node 22.12+ or 24), npm. Java 17 and Maven are needed only for host-side backend development/tests; Docker builds the backend itself.

```powershell
cd D:\codex
# First setup only, if .env does not already exist:
Copy-Item .env.example .env
# Edit .env without replacing an existing database password.
docker compose up --build -d
npm ci
npm run dev
```

Open http://localhost:5173. API: http://localhost:8081. Health: http://localhost:8081/actuator/health. PostgreSQL runs inside Compose, Redis on 6379 and Kafka on 9092. Do not run a second Spring Boot instance when Compose already runs the API.

Existing PostgreSQL volume and records are retained by `docker compose up`. **Do not use `docker compose down -v`** on your project database. Flyway applies additive migrations automatically. Changing POSTGRES_PASSWORD does not reset an existing database user's password.

Previously open incidents remain open until an authorized operator confirms the workflow or cancels an unused assignment. The upgrade does not invent past patient transfers or silently complete old cases.

```powershell
docker compose ps
docker compose logs --tail=100 api
```

For host Java development, supply the database/Redis/Kafka environment variables and a reachable PostgreSQL port, then run `mvn -f backend/pom.xml spring-boot:run`. The Compose database is not published to the host by default. Maven from D:\codex without `-f backend/pom.xml` has no POM.

## Local role accounts

These accounts are enabled only when `RESQNET_LOCAL_DEMO=true`. Local demo password: `password`.

| Portal role | User ID | Scope |
|---|---|---|
| Dispatcher | dispatcher | Dispatch operations |
| Hospital Administrator | hospital-bengaluru-h-01 | Bengaluru H-01 only |
| Paramedic | medic-bengaluru-101 | Bengaluru unit 101 only |
| System Administrator | system-admin | Provisioning and administration |

Every seeded hospital and vehicle receives its own local account using the same naming pattern. Use the hospital code and unit number actually selected by dispatch. Existing `admin` accounts are preserved and locally bound to H-01 or unit 101; they do not control every resource. Existing passwords are never overwritten during startup.

For non-local configuration, disable local demo, set distinct strong credentials for all four initial roles, use HTTPS and narrowly configured origins, and provision hospital/crew bindings with the system administrator API. New non-demo accounts require passwords of at least 12 characters. Existing default-password accounts cannot sign in when local demo is disabled. This is a prototype authentication system with revocable Redis bearer sessions, not an external identity provider.

When moving an existing demo database to non-local configuration, use new bootstrap usernames with strong passwords, or provision strong accounts before disabling demo mode. Changing an environment password does not rotate an existing account's saved password.

## Configuration

See [.env.example](.env.example). Never commit `.env`, database dumps, or tracker tokens. `VITE_CARTO_API_KEY` is a **browser-visible tile key**, even when stored in .env; constrain its provider permissions/referrers. Server credentials must never use a VITE_ prefix. OSRM provides road estimates, not verified live traffic. `RESQNET_BACKEND_URL` overrides the Vite proxy for isolated testing and defaults to http://127.0.0.1:8081.

## Implemented workflow

Intake is saved before assignment. Dispatcher confirms a recommendation; allocation reserves an available, fresh-GPS vehicle and an eligible ICU/general bed in one transaction. Operators can request a specialist and advanced-support vehicle. Ranking uses OSRM seconds consistently, or explicitly labelled distance fallback when routing fails. Crew and hospital must confirm their actions; simulated movement never invents patient pickup, admission, handover or discharge.

See [API reference](docs/API.md), [three-session demonstration](docs/DEMONSTRATION.md), [implementation record](docs/IMPLEMENTATION.md), and [actual validation results](docs/VALIDATION.md).

## Tests

```powershell
npm run lint
npm run test:unit
npm run build
mvn -f backend/pom.xml verify
```

Integration tests use a **separate disposable test database**, API port 8082, Redis DB 15, and a test-only routing server on 18090. Never point them at the application database. `tests/backend.integration.mjs` and `tests/browser.integration.mjs` intentionally reset only the database named in ignored `artifacts/test-database.txt`, and refuse names outside `resqnet_upgrade_<digits>`. Setup and invocation are documented in [validation](docs/VALIDATION.md).

## Limits and data sources

- Seeded hospital names reference real facilities; seeded coordinates, availability, specialist flags and ambulance fleet positions are **academic simulation data**, not verified operational feeds. Live OpenStreetMap facility locations are a separate directory with no asserted bed availability.
- Real ambulance movement requires the ambulance's registered GPS device sending updates. Dispatcher browser GPS fills an incident location only. Demo movement does not overwrite LIVE positions.
- No integration with emergency telephone numbers, ambulance operators, hospital information systems, certified clinical triage, or guaranteed traffic feeds is claimed.
- Public routing/facility services can be slow or unavailable. Missing road geometry is reported; the map does not replace it with a flying straight route.
- This is an academic decision-support prototype and has not been validated for live medical emergency deployment.
