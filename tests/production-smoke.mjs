// Read-only application checks, apart from creating/revoking temporary login sessions.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
const environment=JSON.parse(execFileSync('docker',['inspect','codex-api-1'],{encoding:'utf8'}))[0].Config.Env
const env=Object.fromEntries(environment.map(value=>{const at=value.indexOf('=');return [value.slice(0,at),value.slice(at+1)]}))
const credentials={username:env.RESQNET_DISPATCHER_USERNAME||'dispatcher',password:env.RESQNET_DISPATCHER_PASSWORD||'password',role:'DISPATCHER'}
const base='http://127.0.0.1:8081',results=[]
async function request(path,method='GET',body,token){const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});const text=await response.text();let data;try{data=JSON.parse(text)}catch{data=text}return {status:response.status,data}}
let bearer
for(let i=0;i<120;i++){try{const ready=await request('/actuator/health');if(ready.status!==200||ready.data.status!=='UP')throw new Error('Readiness pending');const r=await request('/api/auth/login','POST',credentials);if(r.status===200){bearer=r.data.accessToken;break}}catch{}await new Promise(resolve=>setTimeout(resolve,1000))}
assert.ok(bearer,'Project API did not become ready for its configured dispatcher')
const health=await request('/actuator/health');assert.equal(health.status,200);assert.equal(health.data.status,'UP');results.push({name:'API health and configured dispatcher login',status:'PASS'})
const scope=await request('/api/me/resources','GET',null,bearer);assert.equal(scope.data.role,'DISPATCHER');results.push({name:'Backend resource authorization',status:'PASS'})
const boot=await request('/api/zones/Bengaluru/bootstrap','GET',null,bearer);assert.equal(boot.status,200);assert.ok(boot.data.hospitals.length>=8);assert.ok(boot.data.ambulances.length>=8);results.push({name:'Persisted hospital and ambulance map data',status:'PASS',hospitals:boot.data.hospitals.length,ambulances:boot.data.ambulances.length})
const measured=await request('/api/system/measurements','GET',null,bearer);assert.equal(measured.status,200);for(const service of ['database','redis','kafka'])assert.equal(measured.data[service],'UP');results.push({name:'Actual PostgreSQL, Redis and Kafka connectivity',status:'PASS'})
assert.equal((await request('/api/zones/Bengaluru/ambulance-recommendation?latitude=NaN&longitude=77.59')).status,400);results.push({name:'Non-finite coordinates rejected',status:'PASS'})
const road=await request('/api/routes?fromLat=12.9716&fromLon=77.5946&toLat=12.9866&toLon=77.6056','GET',null,bearer)
let externalRouting
if(road.status===200){assert.ok(road.data.coordinates.length>2);externalRouting={status:'AVAILABLE',points:road.data.coordinates.length,distanceMeters:road.data.distanceMeters,durationSeconds:road.data.durationSeconds,source:road.data.source}}
else externalRouting={status:'UNAVAILABLE',httpStatus:road.status,message:road.data.error||'External provider unavailable'}
await request('/api/auth/logout','POST',null,bearer);assert.equal((await request('/api/me','GET',null,bearer)).status,401);results.push({name:'Session revocation',status:'PASS'})
writeFileSync('artifacts/production-smoke.json',JSON.stringify({timestamp:new Date().toISOString(),tests:results,externalRouting},null,2))
console.log('Project API smoke checks passed; external routing:',externalRouting)
