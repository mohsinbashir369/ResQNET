import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {chromium} from '@playwright/test'
const db=readFileSync('artifacts/test-database.txt','utf8').trim();assert.match(db,/^resqnet_upgrade_[0-9]+$/)
const sql=q=>execFileSync('docker',['exec','codex-postgres-1','psql','-U','resqnet','-d',db,'-At','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim()
const pause=ms=>new Promise(r=>setTimeout(r,ms)),results=[],errors=[]
async function api(path,method='GET',body,token){const r=await fetch('http://127.0.0.1:8082'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});const text=await r.text();assert.ok(r.ok,`${r.status} ${text}`);return text?JSON.parse(text):null}
const login=async(username,role)=>(await api('/api/auth/login','POST',{username,role,password:'password'})).accessToken
async function personal(token){const ws=new WebSocket('ws://127.0.0.1:8082/ws');ws.locations=[];await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});ws.addEventListener('message',event=>{const text=String(event.data);if(text.startsWith('CONNECTED'))ws.send('SUBSCRIBE\nid:positions\ndestination:/user/queue/events\nack:auto\n\n\0');if(text.includes('AMBULANCE_LOCATION'))ws.locations.push(text)});ws.send(`CONNECT\naccept-version:1.2\nhost:resqnet\nauthorization:Bearer ${token}\nheart-beat:0,0\n\n\0`);return ws}
for(const leg of ['scene','hospital']){const cached=JSON.parse(readFileSync(`artifacts/osrm-${leg}-response.json`,'utf8'));assert.equal(cached.code,'Ok');assert.ok(cached.routes.some(r=>r.geometry.coordinates.length>2),'Run node tests/capture-osrm.mjs before the actual-road journey test')}
const server=await chromium.launchServer({channel:'chrome',headless:true}),browser=await chromium.connect(server.wsEndpoint())
function pass(name,details){results.push({name,status:'PASS',...details});console.log('PASS',name)}
try{
 const dispatcher=await login('dispatcher','DISPATCHER')
 await api('/api/zones/Bengaluru/demo/stop','POST',null,dispatcher)
 sql("TRUNCATE incident_report,notification,event_outbox,incident_history,hospital_reservation,incident; UPDATE hospital SET icu_beds=10,icu_capacity=10,reserved_icu=0,occupied_icu=0,general_available=total_beds-10,general_capacity=total_beds-10,general_reserved=0,general_occupied=0,accepting=false; UPDATE hospital SET accepting=true,latitude=12.9784,longitude=77.5984 WHERE city='Bengaluru' AND code='H-01'; UPDATE ambulance SET status='DISPATCHED',gps_source='SEED' WHERE city='Bengaluru'; UPDATE ambulance SET status='DISPATCHED',gps_source='SEED',latitude=12.9716,longitude=77.5946 WHERE city='Bengaluru' AND unit_number=101")
 await fetch('http://127.0.0.1:18090/mode?value=real')
 await api('/api/zones/Bengaluru/demo/start','POST',null,dispatcher)
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});await ctx.addInitScript(t=>localStorage.setItem('resqnet-token',t),dispatcher)
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:5174',{waitUntil:'domcontentloaded'});await page.getByText('Live response map',{exact:true}).waitFor()
 const report=await api('/api/zones/Bengaluru/reports','POST',{type:'Road workflow test',triage:'Standard',latitude:12.9757,longitude:77.5984},dispatcher)
 sql("UPDATE ambulance SET status='AVAILABLE',location_updated_at=now() WHERE city='Bengaluru' AND unit_number=101")
 const incident=await api(`/api/reports/${report.id}/allocate`,'POST',null,dispatcher)
 assert.equal(incident.ambulanceId,101);pass('Nearest eligible demo ambulance and managed hospital allocated')
 const medic=await login('medic-bengaluru-101','PARAMEDIC'),hospital=await login('hospital-bengaluru-h-01','HOSPITAL_ADMIN')
 const medicSocket=await personal(medic),hospitalSocket=await personal(hospital)
 const transition=(status,token=medic)=>api(`/api/incidents/${incident.id}/transition`,'POST',{status},token)
 await api(`/api/incidents/${incident.id}/hospital-decision`,'POST',{accepted:true},hospital)
 // DEMO allocation automatically confirms simulated acceptance and departure.
 const samples=[],snapshots=[]
 async function waitStatus(target){const until=Date.now()+180000;while(Date.now()<until){const data=await api('/api/zones/Bengaluru/bootstrap','GET',null,dispatcher),i=data.incidents.find(i=>i.id===incident.id),a=data.ambulances.find(a=>a.id===101);samples.push({status:i.status,latitude:a.latitude,longitude:a.longitude});if(['EN_ROUTE','TRANSPORTING'].includes(i.status)){const snapshot=await api(`/api/incidents/${incident.id}/demo-route`,'GET',null,medic);if(snapshot.coordinates)snapshots.push(snapshot)}if(i.status===target)return a;await pause(600)}throw Error('Timeout waiting for '+target)}
 const scene=await waitStatus('ARRIVED_AT_SCENE');assert.ok(samples.some(s=>s.status==='EN_ROUTE'));assert.ok(snapshots.some(s=>s.coordinates.length>3));pass('Automatic departure and scene arrival using actual public OSRM road geometry',{routeVertices:Math.max(...snapshots.map(s=>s.coordinates.length))})
 await pause(2500);assert.equal(sql(`select status from incident where id='${incident.id}'`),'ARRIVED_AT_SCENE');const stopped=await api('/api/zones/Bengaluru/bootstrap');const unit=stopped.ambulances.find(a=>a.id===101);assert.equal(unit.latitude,scene.latitude);assert.equal(unit.longitude,scene.longitude);pass('Vehicle stops at scene and waits for authorized patient pickup')
 await transition('TRANSPORTING');await waitStatus('ARRIVED_AT_HOSPITAL');pass('Confirmed pickup triggers automatic road movement and hospital arrival')
 assert.ok(medicSocket.locations.length>1);assert.ok(hospitalSocket.locations.length>1);medicSocket.close();hospitalSocket.close();pass('Assigned crew and receiving hospital receive the same authenticated STOMP telemetry')
 assert.equal(sql(`select status from hospital_reservation where incident_id='${incident.id}'`),'OCCUPIED');await transition('HANDOVER_COMPLETED',hospital);await transition('COMPLETED');
 await page.waitForFunction(()=>document.querySelectorAll('.incident-marker-svg').length===0,null,{timeout:15000});assert.equal(await page.locator('.resq-route').count(),0);pass('Completed incident marker and route disappear in running browser')
 assert.equal(sql(`select status from incident where id='${incident.id}'`),'COMPLETED');assert.ok(Number(sql(`select count(*) from incident_history where incident_id='${incident.id}'`))>=9);pass('Completed incident and full transition history remain persisted')
 assert.ok(samples.length>5);for(const phase of ['SCENE','HOSPITAL:H-01']){const leg=snapshots.filter(s=>s.phase===phase);assert.ok(leg.length>1);assert.ok(leg.at(-1).distanceMeters<leg[0].distanceMeters);assert.ok(leg.every(s=>s.durationSeconds>=0&&s.distanceMeters>=0))}assert.deepEqual(errors,[]);pass('Position samples, decreasing route remainder and zero browser runtime errors',{samples:samples.length});
 await page.screenshot({path:'artifacts/map-workflow-completed.png',fullPage:true})
 await api('/api/zones/Bengaluru/demo/stop','POST',null,dispatcher)
} catch(e){results.push({name:'Road workflow',status:'FAIL',error:e.stack});console.error(e)} finally {
 await fetch('http://127.0.0.1:18090/mode?value=ok').catch(()=>{})
 const owned=server.process();try{if(process.platform==='win32')execFileSync('taskkill',['/PID',String(owned.pid),'/T','/F'],{stdio:'ignore',timeout:15000});else owned.kill('SIGKILL')}catch{}
 writeFileSync('artifacts/map-workflow-results.json',JSON.stringify({timestamp:new Date().toISOString(),tests:results,errors},null,2));process.exit(results.some(t=>t.status==='FAIL')?1:0)
}
