import {useEffect, useRef, useState} from 'react'
import {X} from 'lucide-react'
import {apiRequest} from '../services/api'

const titles={kafka:'Kafka broker details',redis:'Redis dispatch locks',messages:'Received telemetry events',lag:'Consumer lag',event:'Telemetry event details'}

export default function TelemetryDetails({selection,context,onClose}){
 const dialog=useRef(null),requestActive=useRef(false)
 const [measurements,setMeasurements]=useState(context.coordination.measurements)
 const [events,setEvents]=useState(context.telemetry)
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 const alive=useRef(true)
 useEffect(()=>{alive.current=true;const element=dialog.current;element.showModal();return()=>{alive.current=false;element.close()}},[])
 useEffect(()=>setMeasurements(context.coordination.measurements),[context.coordination.measurements])
 useEffect(()=>setEvents(context.telemetry),[context.telemetry])
 const refresh=async()=>{
  if(requestActive.current)return
  requestActive.current=true;setBusy(true);setError('')
  try{
   const [health,stream]=await Promise.allSettled([apiRequest('/api/system/measurements'),apiRequest('/api/telemetry')])
   if(!alive.current)return
   context.coordination.refresh()
   if(health.status==='fulfilled')setMeasurements(health.value)
   if(stream.status==='fulfilled')setEvents(stream.value.slice(0,40))
   setError([health,stream].filter(result=>result.status==='rejected').map(result=>result.reason?.message||'Telemetry refresh failed').join(' · '))
  }finally{requestActive.current=false;if(alive.current)setBusy(false)}
 }
 const panel=selection.panel
 const locks=context.hospitals.filter(h=>!selection.hospitalId||h.id===selection.hospitalId)
 const row='rounded-xl border border-white/10 bg-white/[.03] p-3'
 return <dialog ref={dialog} onCancel={onClose} aria-labelledby="telemetry-details-title" className="fixed m-auto max-h-[80vh] w-[min(92vw,680px)] overflow-auto rounded-2xl border border-white/10 bg-[#101b2c] p-5 text-slate-200 shadow-2xl backdrop:bg-black/60">
  <div className="mb-4 flex items-center justify-between gap-4"><h2 id="telemetry-details-title" className="text-lg font-semibold text-white">{titles[panel]}</h2><button type="button" onClick={onClose} aria-label="Close telemetry details" className="rounded-lg p-2 hover:bg-white/10"><X size={18}/></button></div>
  <div className="space-y-3 text-xs">
   {panel==='kafka'&&<><p>Backend broker connectivity: <strong>{measurements?.kafka||'Unavailable'}</strong></p><p>Configured local endpoint label: localhost:9092<br/>Event topic: resqnet.events<br/>Pending database outbox records: {measurements?.outboxPending??'Unavailable'}<br/>WebSocket connection: {context.wsStatus||'Disconnected'}</p><p className="text-slate-400">The backend checks cluster metadata to report broker connectivity. Incident and capacity events are persisted in the database outbox before publication. An UP status does not measure delivery latency or guarantee that every pending event is published.</p></>}
   {panel==='redis'&&<><p>Backend Redis connectivity: <strong>{measurements?.redis||'Unavailable'}</strong></p><p className="text-slate-400">Redis stores API sessions and short dispatch reservation leases. No active lease is normal between dispatch operations. This is a Redis-backed lease, not a multi-node Redlock quorum.</p>{!locks.length&&<p>No registered hospital lease readings are available.</p>}{locks.map(h=><div key={h.id} className={row}><strong>{h.name} · {h.id}</strong><p className="mt-2">{h.ttl>0?`Last reported lease TTL: ${h.ttl} seconds`:'No active lease reported'}</p></div>)}<p>Lock contention: {measurements?.lockConflicts||'Not measured'}</p></>}
   {panel==='messages'&&<><p>{events.length} recent events currently loaded from the backend telemetry API.</p><p className="text-slate-400">This is a recent Redis-backed telemetry window, limited to 40 entries here. It is not Kafka's total message count or a throughput measurement.</p>{!events.length&&<p>No telemetry events are currently available.</p>}{events.map((event,index)=><div key={`${event.time}-${index}`} className={row}><strong>{event.type}</strong><p className="mt-1 break-words text-slate-400">{event.time}</p><p className="mt-2 break-words">{event.message}</p></div>)}</>}
   {panel==='lag'&&<><p>Consumer lag: <strong>{measurements?.consumerLag||'Not measured (no consumer group)'}</strong></p><p className="text-slate-400">The application publishes events to Kafka, but no application consumer group is configured for lag monitoring. There are no committed consumer offsets to compare with topic offsets, so zero lag cannot be assumed.</p><p>Pending publisher outbox: {measurements?.outboxPending??'Unavailable'}</p><p className="text-slate-400">Pending outbox records measure unpublished database events; they are a different measurement from consumer lag.</p></>}
   {panel==='event'&&selection.event&&<div className={row}><strong>{selection.event.type}</strong><p className="mt-2 break-words">{selection.event.time}</p><p className="mt-2 break-words">{selection.event.message}</p><p className="mt-3 text-slate-400">Backend telemetry entry. This entry does not include patient notes, credentials or tracker tokens.</p></div>}
   <p className="text-[10px] text-slate-500">Last dependency probe: {measurements?.measuredAt?new Date(measurements.measuredAt).toLocaleString():'No probe timestamp available'}</p>
   {error&&<p role="alert" className="text-rose-300">{error}. Previously loaded values are retained.</p>}
   <button type="button" disabled={busy} onClick={refresh} className="rounded-lg border border-blue-300/20 bg-blue-400/10 px-3 py-2 text-xs text-blue-200 hover:bg-blue-400/20 disabled:opacity-40">{busy?'Refreshing backend telemetry…':'Refresh backend telemetry'}</button>
  </div>
 </dialog>
}
