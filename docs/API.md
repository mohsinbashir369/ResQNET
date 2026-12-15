# API reference

Unless explicitly public, send `Authorization: Bearer <accessToken>`. REST errors return meaningful HTTP status and an error message. No patient notes or credentials are copied into broker coordination events.

## Authentication and scopes

- `POST /api/auth/login`: `{ "username":"dispatcher", "password":"password", "role":"DISPATCHER" }`. Returns accessToken, expiresAt, username and server-assigned role. Select the matching portal role; the dropdown cannot grant a different role.
- `POST /api/auth/logout`: revokes the Redis session, including its WebSocket connection.
- `GET /api/me`, `GET /api/me/resources`: current identity and authorized resource bindings.
- `POST /api/admin/accounts`: system administrator only. Body: username, password (12+ chars), role, city, hospitalCode for hospital users or ambulanceUnit for crew users. Returns no hash/password. Accounts with existing usernames/roles are not silently overwritten.

## Intake and allocation

- `GET /api/zones/{city}/bootstrap`: public map directory/fleet; incident records require an authorized session and are scoped.
- `POST /api/zones/{city}/reports`: dispatcher/system administrator. Body:

```json
{"type":"Road traffic collision","triage":"Critical","latitude":12.9716,"longitude":77.5946,"notes":"Synthetic classroom case","requiresIcu":true,"specialty":"trauma","advancedSupport":false}
```

- `GET /api/zones/{city}/reports`: pending intake inbox; intake persists after a failed allocation.
- `GET /api/reports/{id}/recommendations`: eligibility-filtered hospital ranking with consistent road seconds or labelled fallback kilometres.
- `POST /api/reports/{id}/allocate`: dispatcher confirms allocation, performs availability checks and creates transactional reservations. Duplicate allocation returns 409.
- `GET /api/zones/{city}/ambulance-recommendation?latitude=...&longitude=...&advancedSupport=false`: fresh eligible vehicle recommendation.
- `POST /api/zones/{city}/incidents`: compatibility endpoint for direct dispatcher allocation.

Supported specialty values: general, trauma, cardiac, stroke, burns, obstetric. Omission matches reported emergency type; general explicitly requests no specialist filter. These are operator requirements, not automated diagnoses.

## Human-confirmed lifecycle

`POST /api/incidents/{id}/transition` with `{ "status":"ACCEPTED", "reason":"optional context" }`.

| Current state | Permitted next action | Authorized actor |
|---|---|---|
| ASSIGNED / legacy DISPATCHED | ACCEPTED or REJECTED with reason | Assigned crew |
| ACCEPTED | EN_ROUTE | Assigned crew |
| EN_ROUTE | ARRIVED_AT_SCENE | Assigned crew |
| ARRIVED_AT_SCENE | TRANSPORTING (hospital must have accepted) | Assigned crew |
| TRANSPORTING | ARRIVED_AT_HOSPITAL | Assigned crew |
| ARRIVED_AT_HOSPITAL | HANDOVER_COMPLETED | Receiving hospital |
| HANDOVER_COMPLETED | COMPLETED | Assigned crew |
| Pre-admission states | CANCELLED where allowed | Dispatcher |

System administrators may perform administrative actions. Invalid transitions return 409; wrong-resource actions return 403. No arrival is inferred from map proximity.

- `POST /api/incidents/{id}/hospital-decision`: receiving hospital, `{ "accepted":true }` or `{ "accepted":false,"reason":"Team unavailable" }`. Rejection releases the unused bed and requests reassignment.
- `POST /api/incidents/{id}/reassign`: dispatcher selects alternative eligible hospital; crew rejection also selects another available crew unit. Resource availability is rechecked.
- `POST /api/incidents/{id}/discharge`: receiving hospital, completed handover only. Discharge frees occupied capacity; completing the ambulance trip alone does not free the patient's bed.
- `GET /api/incidents/{id}/history`: authorized timestamped state/actor/reason history.
- `GET /api/zones/{city}/coordination`: scoped case list, balanced capacity ledger and response metric derived from actual timestamps.

## Hospital readiness

Hospital owner/system administrator only:

- `PATCH /api/zones/{city}/hospitals/{code}/capacity`: `{ "icuBeds":10 }`. Changes free ICU beds without removing reservations or occupied beds; transfers free general capacity as needed within total physical capacity.
- `PATCH /api/zones/{city}/hospitals/{code}/readiness`: `{ "specialty":"trauma","available":true }`.
- `PATCH /api/zones/{city}/hospitals/{code}/accepting`: `{ "accepting":false }`.

## Tracking, routes, notifications

- `POST /api/zones/{city}/ambulances/{unit}/tracker-key`: system administrator; returns one-time device credential. Rotation invalidates the previous key. Only its hash is stored.
- `POST /api/tracking/{trackerId}/location`: `X-Tracker-Token` header, body `{ "latitude":12.97,"longitude":77.59,"heading":90,"battery":82 }`. Device, not dispatcher browser, supplies the vehicle location.
- `POST /api/zones/{city}/demo/start` and `/demo/stop`: dispatcher/system administrator. Simulation never overwrites LIVE vehicle positions.
- Existing `/api/routes?fromLat=...&fromLon=...&toLat=...&toLon=...` and facility-directory endpoints remain available to the authorized map client.
- `GET /api/notifications`, `PATCH /api/notifications/{id}/read`: user-specific persistent inbox.
- `GET /api/telemetry`, `GET /api/system/measurements`: dispatcher/system administrator; actual dependency probes and unmeasured labels where instrumentation is absent.

WebSocket `/ws` uses STOMP 1.2 CONNECT with `authorization:Bearer <token>`. Subscribe to `/user/queue/events` for authorized coordination changes. Dispatchers and system administrators additionally subscribe to `/topic/zones/{city}/ambulances` for live coordinate frames; other roles cannot access the fleet-wide topic. Unauthorized subscriptions and client SEND commands are rejected. Coordination events carry stable eventId, city, type, incidentId and time; frontend deduplicates and refreshes authoritative REST state. Coordinate frames update map positions directly. Reconnection uses backoff, cleanup and a REST polling fallback.

## Automatic demo road movement

`GET /api/incidents/{id}/demo-route` requires a session authorized for that incident. Returns the current simulator OSRM geometry, remaining distance (metres), accelerated remaining ETA (seconds) and route phase, or `{}` when no demo leg is moving. It never creates a route or moves a vehicle. The map consumes this geometry instead of independently asking OSRM to select another route for a moving demo unit.

The scheduler uses the same transition validation and transactional reservation accounting as operator actions. For an enabled DEMO vehicle it promotes accepted assignments to EN_ROUTE, then records ARRIVED_AT_SCENE at the road endpoint. TRANSPORTING still requires authorized pickup and an accepted receiving reservation. Hospital arrival records ARRIVED_AT_HOSPITAL and changes the reservation to OCCUPIED. Handover and completion remain authorized user actions. Internal automatic transitions reject vehicles whose GPS source has changed to LIVE. These scheduler actions have SYSTEM history actors.

Assigned crews and receiving hospitals receive authorized coordinate frames on their existing `/user/queue/events` subscription. Dispatchers retain the fleet topic. Coordinate frames include remainingDistanceMeters and remainingEtaSeconds; authoritative bootstrap polling also restores positions after reconnect.
