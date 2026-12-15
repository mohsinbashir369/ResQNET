import {useEffect, useRef, useState} from 'react'
import {apiRequest} from '../services/api'
import {distanceKm} from '../utils/geo'

const moving=status=>['EN_ROUTE','TRANSPORTING'].includes(status)
const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)
const validRoute=route=>Array.isArray(route?.coordinates)&&route.coordinates.length>=2&&route.coordinates.every(validPoint)

// Each incident owns its geometry and requests. A failed leg never erases another leg.
export function useRoadRoutes(city,sessions,ambulances){
 const [routes,setRoutes]=useState({})
 const current=useRef({city,sessions,ambulances,routes})
 const wake=useRef(()=>{})
 current.current={city,sessions,ambulances,routes}
 useEffect(()=>{
  let disposed=false
  const pending=new Set(),attempts=new Map()
  setRoutes({})
  const belongs=(id,destination)=>!disposed&&current.current.city===city&&current.current.sessions.some(s=>s.serverId===id&&`${s.hospitalId}:${s.hospitalPosition}`===destination)
  const write=(id,destination,update)=>{if(belongs(id,destination))setRoutes(old=>({...old,[id]:update(old[id]||{})}))}
  const route=(from,to)=>apiRequest(`/api/routes?fromLat=${from[0]}&fromLon=${from[1]}&toLat=${to[0]}&toLon=${to[1]}`)
  const run=()=>{
   if(disposed||current.current.city!==city)return
   const {sessions,ambulances,routes}=current.current
   const ids=new Set(sessions.map(s=>s.serverId))
   setRoutes(old=>Object.keys(old).some(id=>!ids.has(id))?Object.fromEntries(Object.entries(old).filter(([id])=>ids.has(id))):old)
   for(const key of attempts.keys())if(!ids.has(key.split('/')[0]))attempts.delete(key)
   for(const session of sessions){
    const unit=ambulances.find(a=>String(a.id)===String(session.ambulanceId))
    if(!unit||!validPoint(unit.position)||!validPoint(session.position)||!validPoint(session.hospitalPosition))continue
    const id=session.serverId,destination=`${session.hospitalId}:${session.hospitalPosition}`,now=Date.now(),entry=routes[id]||{}
    const automatic=unit.gpsSource==='DEMO'&&moving(session.status)
    if(automatic){
     const key=`${id}/simulation`,last=attempts.get(key)
     if(!pending.has(key)&&(!last||now-last.time>=1000)){
      pending.add(key);attempts.set(key,{time:now})
      const currentLeg=session.phase==='scene'?'outbound':'hospital'
      if(entry.activePhase!==session.phase)write(id,destination,old=>({...old,[`${currentLeg}Loading`]:true}))
      apiRequest(`/api/incidents/${id}/demo-route`).then(snapshot=>{
       if(current.current.sessions.find(s=>s.serverId===id)?.phase!==session.phase)return
       const expected=session.phase==='scene'?'SCENE':`HOSPITAL:${session.hospitalId}`
       if(snapshot.error){write(id,destination,old=>({...old,simulationError:snapshot.error,[`${currentLeg}Loading`]:false}));return}
       if(!validRoute(snapshot)||snapshot.phase!==expected)return
       const leg=session.phase==='scene'?'outbound':'hospital'
       write(id,destination,old=>({...old,[leg]:snapshot,[`${leg}Loading`]:false,activePhase:session.phase,updatedAt:Date.now(),simulationError:''}))
      }).catch(error=>write(id,destination,old=>({...old,simulationError:error.message||'Simulation route temporarily unavailable'}))).finally(()=>pending.delete(key))
     }
    }
    for(const leg of ['outbound','hospital']){
     // DEMO movement and its displayed current leg share the backend's exact geometry.
     if(automatic&&leg===(session.phase==='scene'?'outbound':'hospital'))continue
     if(leg==='outbound'&&session.phase==='transport')continue
     const from=leg==='outbound'||session.phase==='transport'?unit.position:session.position
     const to=leg==='outbound'?session.position:session.hospitalPosition
     const key=`${id}/${leg}`,last=attempts.get(key)
     const signature=`${destination}:${session.phase}:${session.ambulanceId}`
     const cached=validRoute(entry[leg]),changed=last?.signature!==signature
     const moved=last?.origin&&distanceKm(last.origin,from)>.2
     const refresh=cached&&!automatic&&moving(session.status)&&moved&&now-(last?.time||0)>20000
     if(pending.has(key)||(!changed&&cached&&!refresh)||(!changed&&!cached&&now-(last?.time||0)<5000))continue
     pending.add(key);attempts.set(key,{signature,origin:from,time:now})
     write(id,destination,old=>({...old,[`${leg}Loading`]:true,[`${leg}Error`]:''}))
     route(from,to).then(value=>{
      if(!validRoute(value))throw new Error('Routing provider returned no valid road geometry')
      write(id,destination,old=>{
       const latest=current.current.sessions.find(s=>s.serverId===id)
       const authoritative=unit.gpsSource==='DEMO'&&moving(latest?.status)&&old.activePhase===latest?.phase&&leg===(latest?.phase==='scene'?'outbound':'hospital')
       return {...old,[leg]:authoritative?old[leg]:value,[`${leg}Loading`]:false,[`${leg}Error`]:'',updatedAt:authoritative?old.updatedAt:Date.now()}
      })
     }).catch(error=>write(id,destination,old=>({...old,[`${leg}Loading`]:false,[`${leg}Error`]:error.message||'Road routing temporarily unavailable'}))).finally(()=>pending.delete(key))
    }
   }
  }
  wake.current=run
  const start=window.setTimeout(run,0),timer=window.setInterval(run,1000)
  return()=>{disposed=true;window.clearTimeout(start);window.clearInterval(timer)}
 },[city])
 const assignmentKey=sessions.map(s=>`${s.serverId}:${s.status}:${s.hospitalId}:${s.hospitalPosition}`).join('|')
 useEffect(()=>{wake.current()},[assignmentKey])
 return [routes,setRoutes]
}
