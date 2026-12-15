import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {chromium} from '@playwright/test'
const database=readFileSync('artifacts/test-database.txt','utf8').trim();assert.match(database,/^resqnet_upgrade_[0-9]+$/)
const sql=q=>execFileSync('docker',['exec','codex-postgres-1','psql','-U','resqnet','-d',database,'-At','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim()
const results=[],errors=[],pause=ms=>new Promise(r=>setTimeout(r,ms))
async function api(path,method='GET',body,token){const r=await fetch('http://127.0.0.1:8082'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});const raw=await r.text();assert.ok(r.ok,`${r.status}: ${raw}`);return raw?JSON.parse(raw):null}
const login=async(username,role)=>(await api('/api/auth/login','POST',{username,role,password:'password'})).accessToken
const pass=(name,details={})=>{results.push({name,status:'PASS',...details});console.log('PASS',name)}
const server=await chromium.launchServer({channel:'chrome',headless:true}),browser=await chromium.connect(server.wsEndpoint())
let dispatcher
try{
 for(let i=0;i<90;i++){try{dispatcher=await login('dispatcher','DISPATCHER');break}catch{}await pause(1000)}assert.ok(dispatcher)
 await api('/api/zones/Bengaluru/demo/stop','POST',null,dispatcher);await fetch('http://127.0.0.1:18090/mode?value=ok')
 sql("TRUNCATE incident_report,notification,event_outbox,incident_history,hospital_reservation,incident; UPDATE hospital SET icu_beds=10,icu_capacity=10,reserved_icu=0,occupied_icu=0,general_available=total_beds-10,general_capacity=total_beds-10,general_reserved=0,general_occupied=0,accepting=false,trauma=true; UPDATE hospital SET accepting=true WHERE city='Bengaluru' AND code in ('H-01','H-02'); UPDATE hospital SET latitude=12.9846,longitude=77.5984 WHERE city='Bengaluru' AND code='H-01'; UPDATE hospital SET latitude=12.991,longitude=77.611 WHERE city='Bengaluru' AND code='H-02'; UPDATE ambulance SET status='DISPATCHED',gps_source='SEED' WHERE city='Bengaluru'; UPDATE ambulance SET status='AVAILABLE',gps_source='LIVE',location_updated_at=now(),latitude=12.9716,longitude=77.5946 WHERE city='Bengaluru' AND unit_number=101; UPDATE ambulance SET status='AVAILABLE',gps_source='LIVE',location_updated_at=now(),latitude=12.9866,longitude=77.6056 WHERE city='Bengaluru' AND unit_number=102")
 const cases=[]
 for(const [label,latitude,longitude] of [['A',12.9757,77.5984],['B',12.9902,77.6088]]){const report=await api('/api/zones/Bengaluru/reports','POST',{type:`Route visibility ${label}`,triage:'Standard',latitude,longitude},dispatcher);cases.push(await api(`/api/reports/${report.id}/allocate`,'POST',null,dispatcher))}
 assert.notEqual(cases[0].ambulanceId,cases[1].ambulanceId);pass('Backend allocates two simultaneous incidents independently')
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});await ctx.addInitScript(t=>localStorage.setItem('resqnet-token',t),dispatcher)
 let failedOnce=false
 await ctx.route('**/api/routes?*',route=>{const u=new URL(route.request().url());if(!failedOnce&&Number(u.searchParams.get('fromLat'))===12.9716&&Number(u.searchParams.get('toLat'))===12.9757){failedOnce=true;return route.fulfill({status:503,json:{error:'Test-only one-leg routing outage'}})}return route.continue()})
 const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:5174',{waitUntil:'domcontentloaded'});await page.getByText('Live response map',{exact:true}).waitFor()
 const [a,b]=cases,paths=id=>page.locator(`.resq-incident-${id}`)
 await page.locator(`.resq-incident-${a.id}.resq-route-hospital`).waitFor({state:'attached'});assert.equal(await page.locator(`.resq-incident-${a.id}.resq-route-outbound`).count(),0);assert.ok(failedOnce);pass('A failed approach request does not hide the independently fetched hospital leg')
 await page.waitForFunction(()=>document.querySelectorAll('.resq-route').length===4,null,{timeout:20000});assert.equal(await paths(a.id).count(),2);assert.equal(await paths(b.id).count(),2);assert.equal(await page.locator('.resq-route-planned').count(),4)
 for(const leg of ['outbound','hospital']){const path=page.locator(`.resq-incident-${a.id}.resq-route-${leg}`);assert.equal(await path.getAttribute('stroke'),leg==='outbound'?'#FF1744':'#A855F7');assert.ok(await path.getAttribute('stroke-dasharray'));assert.ok((await path.getAttribute('d')).length>10);assert.ok(await path.evaluate(p=>{const b=p.closest('svg').getBoundingClientRect(),s=getComputedStyle(p),r=p.getBoundingClientRect();return b.width>0&&b.height>0&&(r.width>0||r.height>0)&&s.visibility==='visible'&&parseFloat(s.strokeWidth)>0}))}
 pass('ASSIGNED cases show four real SVG road polylines: red and purple planned legs, with retry recovery')
 sql("UPDATE ambulance SET location_updated_at=now()-interval '2 minutes' WHERE city='Bengaluru' AND unit_number in (101,102)");await pause(4000);assert.equal(await page.locator('.resq-route').count(),4);pass('Planned routes survive stale vehicle GPS')
 await page.evaluate(()=>window.scrollTo(0,0));await page.locator(`[data-dispatch="${a.id}"]`).getByRole('button',{name:'Focus on map',exact:true}).click();await pause(800)
 const mapBox=await page.locator('.leaflet-container').boundingBox();assert.ok(mapBox.y>=0&&mapBox.y+mapBox.height<=1000)
 for(const title of [`Rescue Unit ${a.ambulanceId}`,`Incident ${a.incidentNumber}`,`Receiving hospital ${a.hospitalId}`]){const box=await page.getByTitle(title,{exact:true}).boundingBox();assert.ok(box&&box.x>=mapBox.x-10&&box.x+box.width<=mapBox.x+mapBox.width+10&&box.y>=mapBox.y-10&&box.y+box.height<=mapBox.y+mapBox.height+10,`Focus misses ${title}: ${JSON.stringify({box,mapBox})}`)}
 pass('Focus scrolls the actual map into view and fits vehicle, incident and hospital')
 for(const c of cases){assert.equal(await page.getByTitle(`Rescue Unit ${c.ambulanceId}`,{exact:true}).count(),1);assert.equal(await page.getByTitle(`Incident ${c.incidentNumber}`,{exact:true}).count(),1)}pass('Both assigned vehicles are unclustered and both incident pins remain rendered')
 await page.screenshot({path:'artifacts/routes-assigned.png',fullPage:true});await page.locator('.leaflet-container').screenshot({path:'artifacts/routes-assigned-map.png'})
 const medics=await Promise.all(cases.map(c=>login(`medic-bengaluru-${c.ambulanceId}`,'PARAMEDIC')))
 const transition=(c,status,token)=>api(`/api/incidents/${c.id}/transition`,'POST',{status},token)
 for(let i=0;i<cases.length;i++)await transition(cases[i],'ACCEPTED',medics[i])
 await pause(3500);assert.equal(sql("select count(*) from incident where status='ACCEPTED'"),'2');assert.equal(await page.locator('.resq-route-planned').count(),4);pass('ACCEPTED cases retain both planned legs without bypassing departure confirmation in LIVE mode')
 sql("UPDATE ambulance SET location_updated_at=now() WHERE city='Bengaluru' AND unit_number in (101,102)")
 for(let i=0;i<cases.length;i++)await transition(cases[i],'EN_ROUTE',medics[i])
 await page.waitForFunction(()=>document.querySelectorAll('.resq-route-outbound.resq-route-active').length===2,null,{timeout:15000});assert.equal(await page.locator('.resq-route-hospital.resq-route-planned').count(),2)
 for(const c of cases)assert.equal(await page.locator(`.resq-incident-${c.id}.resq-route-outbound`).getAttribute('stroke-dasharray'),null)
 pass('EN_ROUTE makes both red approach legs solid while retaining dashed purple hospital legs')
 const initial=(await api('/api/zones/Bengaluru/bootstrap')).ambulances
 sql("UPDATE ambulance SET gps_source='SEED' WHERE city='Bengaluru' AND unit_number in (101,102)");await api('/api/zones/Bengaluru/demo/start','POST',null,dispatcher)
 async function waitStatus(c,status){const deadline=Date.now()+90000;while(Date.now()<deadline){if(sql(`select status from incident where id='${c.id}'`)===status)return;await pause(700)}throw Error('Timed out waiting for '+status)}
 await Promise.all(cases.map(c=>waitStatus(c,'ARRIVED_AT_SCENE')))
 const after=(await api('/api/zones/Bengaluru/bootstrap')).ambulances
 for(const c of cases){const before=initial.find(u=>u.id===c.ambulanceId),later=after.find(u=>u.id===c.ambulanceId);assert.ok(before.latitude!==later.latitude||before.longitude!==later.longitude)}
 assert.equal(await page.locator('.resq-route').count(),4);pass('Two DEMO vehicles move along independent routes and stop at their own scenes')
 const receiving=await login(`hospital-bengaluru-${a.hospitalId.toLowerCase()}`,'HOSPITAL_ADMIN')
 await api(`/api/incidents/${a.id}/hospital-decision`,'POST',{accepted:true},receiving);await transition(a,'TRANSPORTING',medics[0])
 await page.locator(`.resq-incident-${a.id}.resq-route-hospital.resq-route-active`).waitFor({state:'attached',timeout:20000});assert.equal(await paths(b.id).count(),2);assert.equal(await paths(a.id).count(),2)
 pass('TRANSPORTING shows the solid purple leg and retains the other incident routes')
 await page.screenshot({path:'artifacts/routes-transporting.png',fullPage:true})
 await waitStatus(a,'ARRIVED_AT_HOSPITAL');await transition(a,'HANDOVER_COMPLETED',receiving);await transition(a,'COMPLETED',medics[0])
 await page.waitForFunction(id=>document.querySelectorAll(`.resq-incident-${id}`).length===0,a.id,{timeout:15000});assert.equal(await page.getByTitle(`Incident ${a.incidentNumber}`,{exact:true}).count(),0);assert.equal(await paths(b.id).count(),2);assert.equal(await page.getByTitle(`Incident ${b.incidentNumber}`,{exact:true}).count(),1)
 pass('COMPLETED removes only its own routes and marker, preserving the simultaneous active case')
 await transition(b,'CANCELLED',dispatcher);await page.waitForFunction(()=>document.querySelectorAll('.resq-route,.incident-marker-svg').length===0,null,{timeout:15000})
 assert.equal(sql(`select count(*) from incident where id in ('${a.id}','${b.id}')`),'2');assert.ok(Number(sql(`select count(*) from incident_history where incident_id='${a.id}'`))>=9);assert.equal(sql(`select status from incident where id='${b.id}'`),'CANCELLED');pass('CANCELLED cleanup preserves both incident records and lifecycle history')
 assert.deepEqual(errors,[]);pass('No browser JavaScript runtime errors across the multi-incident lifecycle')
} catch(e){results.push({name:'Multi-incident route visualization',status:'FAIL',error:e.stack});console.error(e)} finally {
 if(dispatcher)await api('/api/zones/Bengaluru/demo/stop','POST',null,dispatcher).catch(()=>{})
 const owned=server.process();try{if(process.platform==='win32')execFileSync('taskkill',['/PID',String(owned.pid),'/T','/F'],{stdio:'ignore',timeout:15000});else owned.kill('SIGKILL')}catch{}
 writeFileSync('artifacts/route-visibility-results.json',JSON.stringify({timestamp:new Date().toISOString(),database,routing:'Deterministic test-only multi-segment road fixture; real OSRM geometry is verified separately',tests:results,errors},null,2));process.exit(results.some(r=>r.status==='FAIL')?1:0)
}
