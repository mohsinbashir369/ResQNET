import http from 'node:http'
import {readFileSync,existsSync} from 'node:fs'
let mode='ok'
const server=http.createServer(async (request,response)=>{
 const url=new URL(request.url,'http://localhost')
 response.setHeader('Content-Type','application/json')
 if(url.pathname==='/mode'){mode=url.searchParams.get('value')||'ok';response.end('{}');return}
 if(mode==='failure'){response.statusCode=503;response.end('{"code":"Unavailable"}');return}
 const coordinates=url.pathname.split('/').at(-1).split(';').map(value=>value.split(',').map(Number))
 const distance=(a,b)=>Math.hypot((a[0]-b[0])*108000,(a[1]-b[1])*111000)
 if(url.pathname.startsWith('/table')){
  const sources=(url.searchParams.get('sources')||'0').split(';').map(Number),destinations=(url.searchParams.get('destinations')||'0').split(';').map(Number)
  response.end(JSON.stringify({code:'Ok',durations:sources.map(source=>destinations.map((destination,index)=>mode==='partial'&&(sources.length>1?source===sources[0]:index===0)?null:distance(coordinates[source],coordinates[destination])/10))}));return
 }
 if(mode==='real'){const [a,b]=coordinates;const same=(p,q)=>Math.abs(p[0]-q[0])<.0001&&Math.abs(p[1]-q[1])<.0001;const recorded=same(a,[77.5946,12.9716])&&same(b,[77.5984,12.9757])?'artifacts/osrm-scene-response.json':same(a,[77.5984,12.9757])&&same(b,[77.5984,12.9784])?'artifacts/osrm-hospital-response.json':null;if(recorded&&existsSync(recorded)){response.end(readFileSync(recorded));return}try{const upstream=await fetch('https://router.project-osrm.org'+url.pathname+url.search,{signal:AbortSignal.timeout(15000)});response.statusCode=upstream.status;response.end(await upstream.text())}catch{response.statusCode=503;response.end('{}')}return}
 const [from,to]=coordinates
 if(mode==='slow-second'&&Math.abs(to[1]-13.0957)<0.0001)await new Promise(resolve=>setTimeout(resolve,8000))
 const corner=[to[0],from[1]],geometry=[from,corner,to],length=distance(from,corner)+distance(corner,to)
 response.end(JSON.stringify({code:'Ok',routes:[{distance:length,duration:length/10,geometry:{coordinates:geometry},legs:[{steps:[]}]}]}))
})
server.listen(18090,'0.0.0.0',()=>console.log('Test-only routing fixture on 18090'))
