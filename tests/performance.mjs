import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
const results=[]
for(const path of ['/actuator/health','/api/zones/Bengaluru/bootstrap']){
 const times=[]
 for(let i=0;i<20;i++){
  const start=performance.now(),response=await fetch('http://127.0.0.1:8082'+path)
  assert.equal(response.status,200);await response.text();times.push(performance.now()-start)
 }
 const sorted=[...times].sort((a,b)=>a-b)
 results.push({path,samples:times.length,minMs:sorted[0],medianMs:sorted[Math.floor(sorted.length/2)],p95Ms:sorted[Math.ceil(sorted.length*.95)-1],maxMs:sorted.at(-1),rawMs:times})
}
writeFileSync('artifacts/performance-results.json',JSON.stringify({timestamp:new Date().toISOString(),environment:'Local Docker test API, sequential reads, 20 requests per endpoint; not a production benchmark',results},null,2))
console.log(results.map(({rawMs,...result})=>result))
