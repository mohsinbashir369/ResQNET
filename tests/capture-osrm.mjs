import {writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const legs=[['scene','77.5946,12.9716;77.5984,12.9757'],['hospital','77.5984,12.9757;77.5984,12.9784']]
mkdirSync('artifacts',{recursive:true});const captured=[]
for(const [name,points] of legs){const url=`https://router.project-osrm.org/route/v1/driving/${points}?alternatives=true&overview=full&geometries=geojson&steps=true`;const r=await fetch(url,{signal:AbortSignal.timeout(20000)});assert.equal(r.status,200,'Public OSRM unavailable; do not substitute synthetic geometry');const body=await r.json();assert.equal(body.code,'Ok');assert.ok(body.routes.some(route=>route.geometry.coordinates.length>2));writeFileSync(`artifacts/osrm-${name}-response.json`,JSON.stringify(body));captured.push({name,url,capturedAt:new Date().toISOString(),vertices:body.routes[0].geometry.coordinates.length});console.log('Captured public OSRM',name,captured.at(-1).vertices,'vertices')}
writeFileSync('artifacts/osrm-capture.json',JSON.stringify(captured,null,2))
