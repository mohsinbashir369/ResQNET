import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {chromium} from '@playwright/test'

const database = readFileSync('artifacts/test-database.txt', 'utf8').trim()
assert.match(database, /^resqnet_upgrade_[0-9]+$/)
const sql = query => execFileSync('docker', ['exec', 'codex-postgres-1', 'psql', '-U', 'resqnet', '-d', database, '-At', '-v', 'ON_ERROR_STOP=1', '-c', query], {encoding:'utf8'}).trim()
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function api(path, method='GET', body, token, expected=200) {
  const response = await fetch('http://127.0.0.1:8082'+path, {method, headers:{'Content-Type':'application/json', ...(token ? {Authorization:`Bearer ${token}`} : {})}, ...(body ? {body:JSON.stringify(body)} : {})})
  const raw = await response.text()
  assert.equal(response.status, expected, raw)
  return raw ? JSON.parse(raw) : null
}
const login = async (username, role) => (await api('/api/auth/login', 'POST', {username, role, password:'password'})).accessToken
const results = []
const pass = name => { results.push({name, status:'PASS'}); console.log('PASS', name) }
let server
try {
  let dispatcher
  for (let attempt=0; attempt<60; attempt++) { try { dispatcher = await login('dispatcher', 'DISPATCHER'); break } catch {} await pause(1000) }
  assert.ok(dispatcher)
  await api('/api/zones/Bengaluru/demo/stop', 'POST', null, dispatcher, 204)
  for(const id of sql("SELECT id FROM incident WHERE type LIKE 'Demo controls %' AND status NOT IN ('COMPLETED','CANCELLED','TRANSPORTING','ARRIVED_AT_HOSPITAL','HANDOVER_COMPLETED')").split('\n').filter(Boolean)) await api(`/api/incidents/${id}/transition`, 'POST', {status:'CANCELLED',reason:'Isolated demo test retry'}, dispatcher, 204)
  // Only the isolated test database is modified. Existing incidents/history are retained.
  sql("UPDATE hospital SET accepting=false WHERE city='Bengaluru'; UPDATE hospital SET accepting=true,trauma=true WHERE city='Bengaluru' AND code='H-01'; UPDATE ambulance SET status='DISPATCHED',gps_source='SEED' WHERE city='Bengaluru'; UPDATE ambulance SET status='AVAILABLE',gps_source='LIVE',location_updated_at=now(),latitude=12.9716,longitude=77.5946 WHERE city='Bengaluru' AND unit_number=101")
  const report = await api('/api/zones/Bengaluru/reports', 'POST', {type:'Demo controls runtime verification', triage:'Standard', latitude:13.0757, longitude:77.6984}, dispatcher)
  const incident = await api(`/api/reports/${report.id}/allocate`, 'POST', null, dispatcher)
  const path = `/api/incidents/${incident.id}/demo-control`
  const state = () => sql(`SELECT status FROM incident WHERE id='${incident.id}'`)
  const waitState = async expected => { for (let i=0; i<100; i++) { if(state()===expected)return; await pause(200) } assert.equal(state(), expected) }
  await api(path, 'POST', {action:'SPEED', multiplier:2}, dispatcher, 409)
  pass('LIVE vehicle rejects demo controls')
  sql("UPDATE ambulance SET gps_source='SEED' WHERE city='Bengaluru' AND unit_number=101")
  await api('/api/zones/Bengaluru/demo/start', 'POST', null, dispatcher, 204)
  await api(path, 'POST', {action:'SPEED',multiplier:2}, undefined, 403)
  const medic = await login('medic-bengaluru-101', 'PARAMEDIC')
  await api(path, 'POST', {action:'SPEED',multiplier:2}, medic, 403)
  await api(path, 'POST', {action:'SPEED', multiplier:99}, dispatcher, 400)
  pass('Demo controls require operations authorization and valid speed')
  for (const multiplier of [2,5,10,20,1]) {
    await api(path, 'POST', {action:'SPEED', multiplier}, dispatcher)
    assert.equal((await api(path, 'GET', null, medic)).multiplier, multiplier)
  }
  pass('All requested speeds are stored by backend and readable across portals')
  sql("UPDATE ambulance SET status='AVAILABLE',gps_source='DEMO',location_updated_at=now(),latitude=12.9816,longitude=77.6046 WHERE city='Bengaluru' AND unit_number=102")
  await fetch('http://127.0.0.1:18090/mode?value=slow-second')
  const secondReport=await api('/api/zones/Bengaluru/reports','POST',{type:'Demo controls second incident',triage:'Standard',latitude:13.0957,longitude:77.7184},dispatcher)
  const second=await api(`/api/reports/${secondReport.id}/allocate`,'POST',null,dispatcher)
  assert.notEqual(incident.ambulanceId,second.ambulanceId)
  await waitState('EN_ROUTE')
  // Wait until the first road geometry is ready, then check another case cannot block its ticks.
  for(let attempt=0;attempt<50;attempt++){if((await api(`/api/incidents/${incident.id}/demo-route`,'GET',null,dispatcher)).coordinates)break;await pause(200)}
  const firstBeforeSlow=sql("SELECT latitude||','||longitude FROM ambulance WHERE city='Bengaluru' AND unit_number=101")
  await pause(1500)
  assert.notEqual(sql("SELECT latitude||','||longitude FROM ambulance WHERE city='Bengaluru' AND unit_number=101"),firstBeforeSlow)
  assert.equal((await api(`/api/incidents/${second.id}/demo-route`,'GET',null,dispatcher)).loading,true)
  await fetch('http://127.0.0.1:18090/mode?value=ok')
  pass('A slow routing request for another incident does not stall an ambulance already following its road')
  server = await chromium.launchServer({channel:'chrome', headless:true})
  const browser = await chromium.connect(server.wsEndpoint())
  const context = await browser.newContext()
  await context.addInitScript(token => localStorage.setItem('resqnet-token', token), dispatcher)
  const page = await context.newPage()
  await page.goto('http://127.0.0.1:5174', {waitUntil:'domcontentloaded'})
  const banner = page.locator(`[data-dispatch="${incident.id}"]`)
  await waitState('EN_ROUTE')
  await waitState('EN_ROUTE')
  await banner.getByRole('button',{name:'Focus on map',exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.resq-route').length===2)
  await page.getByRole('button',{name:'Show all routes',exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.resq-route').length===4)
  await banner.getByRole('button',{name:'Focus on map',exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.resq-route').length===2)
  pass('Selected incident shows only its two legs; all-routes toggle and focus work independently')
  const before = sql("SELECT latitude||','||longitude FROM ambulance WHERE city='Bengaluru' AND unit_number=101")
  await pause(1800)
  const snapshot=await api(`/api/incidents/${incident.id}/demo-route`,'GET',null,dispatcher)
  assert.ok(snapshot.coordinates.length>=2);assert.ok(snapshot.remainingCoordinates.length>=2)
  const position=sql("SELECT latitude||','||longitude FROM ambulance WHERE city='Bengaluru' AND unit_number=101").split(',').map(Number)
  assert.ok(Math.abs(position[0]-12.9716)<0.00001||Math.abs(position[1]-77.6984)<0.00001,'Ambulance deviated from routed road segments')
  assert.notEqual(sql("SELECT latitude||','||longitude FROM ambulance WHERE city='Bengaluru' AND unit_number=101"), before)
  pass('Allocation automatically starts DEMO road movement without crew-start click')
  await banner.getByRole('button', {name:'5×', exact:true}).click()
  assert.equal((await api(path, 'GET', null, dispatcher)).multiplier, 5)
  await banner.getByRole('button', {name:'Reach incident now', exact:true}).click()
  await waitState('ARRIVED_AT_SCENE')
  const parked = sql("SELECT latitude||','||longitude FROM ambulance WHERE city='Bengaluru' AND unit_number=101")
  await pause(1200)
  assert.equal(sql("SELECT latitude||','||longitude FROM ambulance WHERE city='Bengaluru' AND unit_number=101"), parked)
  pass('Browser speed and reach-incident controls advance then stop at scene')
  assert.equal(sql(`SELECT status FROM hospital_reservation WHERE incident_id='${incident.id}'`), 'ACCEPTED')
  sql(`UPDATE hospital_reservation SET status='PENDING' WHERE incident_id='${incident.id}'`)
  sql("UPDATE hospital SET accepting=false WHERE city='Bengaluru' AND code='H-01'")
  await api(path,'POST',{action:'PICKUP'},dispatcher,409)
  sql("UPDATE hospital SET accepting=true WHERE city='Bengaluru' AND code='H-01'")
  await banner.getByRole('button', {name:'Confirm demo patient pickup', exact:true}).click()
  await waitState('TRANSPORTING')
  pass('Eligible reserved hospital is automatically confirmed; pickup needs no hospital acceptance click')
  await banner.getByRole('button', {name:'Reach hospital now', exact:true}).click()
  await waitState('ARRIVED_AT_HOSPITAL')
  await banner.getByRole('button', {name:'Complete demo task', exact:true}).click()
  await waitState('COMPLETED')
  await banner.waitFor({state:'detached'})
  assert.equal(await page.locator(`.resq-incident-${incident.id}`).count(), 0)
  assert.equal(sql(`SELECT count(*) FROM incident WHERE id='${incident.id}'`), '1')
  const history = sql(`SELECT string_agg(to_status,', ' ORDER BY created_at) FROM incident_history WHERE incident_id='${incident.id}'`)
  for(const status of ['ACCEPTED','EN_ROUTE','ARRIVED_AT_SCENE','TRANSPORTING','ARRIVED_AT_HOSPITAL','HANDOVER_COMPLETED','COMPLETED']) assert.ok(history.includes(status), history)
  assert.equal(sql(`SELECT status FROM hospital_reservation WHERE incident_id='${incident.id}'`), 'OCCUPIED')
  const hospitalContext=await browser.newContext()
  const hospitalToken=await login('hospital-bengaluru-h-01','HOSPITAL_ADMIN')
  await hospitalContext.addInitScript(token=>localStorage.setItem('resqnet-token',token),hospitalToken)
  const hospitalPage=await hospitalContext.newPage()
  await hospitalPage.goto('http://127.0.0.1:5174',{waitUntil:'domcontentloaded'})
  await hospitalPage.getByRole('button',{name:'Hospital Portal',exact:true}).click()
  await hospitalPage.getByRole('region',{name:'Incoming patients'}).getByText('Eligible beds and specialists are reserved during allocation. No separate hospital acceptance is required.').waitFor()
  await hospitalPage.getByRole('region',{name:'Incoming patients'}).getByText(new RegExp(second.incidentNumber)).waitFor()
  pass('Hospital portal prominently shows its incoming patients without an acceptance gate')
  await page.screenshot({path:'artifacts/route-flow-selected.png',fullPage:true})
  await api(`/api/incidents/${second.id}/transition`,'POST',{status:'CANCELLED',reason:'Isolated simultaneous-route test complete'},dispatcher,204)
  pass('Browser hospital arrival and completion remove active routes while preserving history and occupied bed')
} finally {
  writeFileSync('artifacts/route-flow-results.json', JSON.stringify({timestamp:new Date().toISOString(), database, results}, null, 2))
  if(server) { try { execFileSync('taskkill', ['/PID', String(server.process().pid), '/T', '/F'], {stdio:'ignore', timeout:15000}) } catch {} }
}
console.log(`${results.length} checks passed`)
process.exit(0)
