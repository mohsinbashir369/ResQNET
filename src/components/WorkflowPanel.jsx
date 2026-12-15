import {useRef, useState} from 'react'
import {apiRequest} from '../services/api'
import {Badge, SectionTitle} from './DashboardCards'
import {durationLabel} from '../utils/geo'
const next={DISPATCHED:'ACCEPTED',ASSIGNED:'ACCEPTED',ACCEPTED:'EN_ROUTE',EN_ROUTE:'ARRIVED_AT_SCENE',ARRIVED_AT_SCENE:'TRANSPORTING',TRANSPORTING:'ARRIVED_AT_HOSPITAL',HANDOVER_COMPLETED:'COMPLETED'}
const labels={ACCEPTED:'Accept assignment',EN_ROUTE:'Confirm departure',ARRIVED_AT_SCENE:'Confirm arrival at scene',TRANSPORTING:'Confirm patient pickup and transport',ARRIVED_AT_HOSPITAL:'Confirm hospital arrival',COMPLETED:'Complete assignment'}
export default function WorkflowPanel({coordination,city,page,notify,roadRoutes}){
 const [busy,setBusy]=useState(null),[reasons,setReasons]=useState({}),[histories,setHistories]=useState({});const lock=useRef(false)
 const {scope,incidents,capacity}=coordination
 if(!scope)return null
 const operator=['DISPATCHER','SYSTEM_ADMIN'].includes(scope.role)
 const hospital=scope.role==='HOSPITAL_ADMIN'||scope.role==='SYSTEM_ADMIN'
 const crew=scope.role==='PARAMEDIC'||scope.role==='SYSTEM_ADMIN'
 const ownHospital=code=>scope.role==='SYSTEM_ADMIN'||scope.resources.some(item=>item.city===city&&item.hospital_code===code)
 const ownUnit=unit=>scope.role==='SYSTEM_ADMIN'||scope.resources.some(item=>item.city===city&&item.ambulance_unit===unit)
 const run=async(id,path,body)=>{if(lock.current)return;lock.current=true;setBusy(id);try{await apiRequest(path,{method:'POST',...(body?{body:JSON.stringify(body)}:{})});if(body?.status)window.dispatchEvent(new window.CustomEvent('resqnet-incident-transition',{detail:{id,status:body.status}}));coordination.refresh();notify('Coordination record updated.')}catch(error){notify(error.message)}finally{lock.current=false;setBusy(null)}}
 const action=(item,status)=>run(item.id,`/api/incidents/${item.id}/transition`,{status})
 const history=async id=>{try{setHistories(old=>({...old,[id]:old[id]?null:undefined}));const rows=await apiRequest(`/api/incidents/${id}/history`);setHistories(old=>({...old,[id]:rows}))}catch(error){notify(error.message)}}
 return <section className="mt-5 rounded-xl border border-white/[.07] glass-panel p-4" aria-label="Operational workflow">
  <SectionTitle eyebrow="Human confirmed coordination" title={page==='Hospital Portal'?'Incoming cases and handovers':page==='Paramedic Field'?'Your emergency assignments':'Incident activity and history'}/>
  <p className="mb-3 text-[10px] text-slate-500">Academic simulation and operator-managed readiness. Each action is authorized and saved by the backend.</p>
  {coordination.error&&<p role="alert" className="mb-3 text-xs text-rose-300">{coordination.error}</p>}
  {!incidents.length&&<p className="text-xs text-slate-500">No incidents assigned to your authorized resources in {city}.</p>}
  <div className="max-h-[620px] space-y-3 overflow-auto">{incidents.map(item=>{
   const cap=capacity.find(h=>h.code===item.hospital_code),route=roadRoutes[item.id]?.hospital
   return <article key={item.id} className="rounded-lg border border-white/[.06] bg-white/[.02] p-3 text-xs" data-incident={item.id}>
    <div className="flex flex-wrap justify-between gap-2"><strong>{item.incident_number} - {item.type}</strong><Badge color={item.status==='COMPLETED'?'green':'amber'}>{item.status}</Badge></div>
    <p className="mt-2 text-slate-400">Rescue {item.ambulance_unit} to {item.hospital_code} | {Number(item.latitude).toFixed(5)}, {Number(item.longitude).toFixed(5)}</p>
    <p className="mt-1 text-[10px] text-slate-500">Hospital: {item.reservation_status||'No active reservation'} | {route?`${(route.distanceMeters/1000).toFixed(1)} km / ${durationLabel(route.durationSeconds)}`:'Road estimate awaiting routing'} | {item.allocation_method||'Legacy allocation: method unavailable'}</p>
    {cap&&<p className="mt-1 text-[10px] text-slate-500">{item.requires_icu?'ICU bed required':'General bed required'} | ICU total {cap.icu_capacity} | available {cap.icu_beds} | reserved {cap.reserved_icu} | occupied {cap.occupied_icu} ({cap.data_source}) | General available {cap.general_available}, reserved {cap.general_reserved}, occupied {cap.general_occupied}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
     {crew&&ownUnit(item.ambulance_unit)&&next[item.status]&&!(item.gps_source==='DEMO'&&['ACCEPTED','EN_ROUTE','TRANSPORTING'].includes(item.status))&&<button disabled={busy===item.id||(next[item.status]==='TRANSPORTING'&&item.reservation_status!=='ACCEPTED')} onClick={()=>action(item,next[item.status])} className="rounded-lg bg-blue-500 px-3 py-2 text-[10px] font-bold disabled:opacity-40">{labels[next[item.status]]}</button>}
     {crew&&ownUnit(item.ambulance_unit)&&['ASSIGNED','DISPATCHED'].includes(item.status)&&<><input aria-label="Assignment rejection reason" maxLength={500} value={reasons[item.id]||''} onChange={event=>setReasons(old=>({...old,[item.id]:event.target.value}))} placeholder="Reason if unable to accept" className="rounded-lg bg-[#101b2c] p-2 text-[10px]"/><button disabled={busy===item.id||!reasons[item.id]?.trim()} onClick={()=>run(item.id,`/api/incidents/${item.id}/transition`,{status:'REJECTED',reason:reasons[item.id]})} className="rounded-lg border border-rose-400/20 px-3 py-2 text-[10px] disabled:opacity-40">Reject assignment</button></>}
     {hospital&&ownHospital(item.hospital_code)&&item.reservation_status==='PENDING'&&<><button disabled={busy===item.id} onClick={()=>run(item.id,`/api/incidents/${item.id}/hospital-decision`,{accepted:true})} className="rounded-lg bg-emerald-600 px-3 py-2 text-[10px]">Accept incoming case</button><input aria-label={`Rejection reason ${item.incident_number}`} maxLength={500} value={reasons[item.id]||''} onChange={event=>setReasons(old=>({...old,[item.id]:event.target.value}))} placeholder="Reason for rejection" className="rounded-lg bg-[#101b2c] p-2 text-[10px]"/><button disabled={busy===item.id||!reasons[item.id]?.trim()} onClick={()=>run(item.id,`/api/incidents/${item.id}/hospital-decision`,{accepted:false,reason:reasons[item.id]})} className="rounded-lg border border-rose-400/20 px-3 py-2 text-[10px] disabled:opacity-40">Reject case</button></>}
     {hospital&&ownHospital(item.hospital_code)&&item.status==='ARRIVED_AT_HOSPITAL'&&<button disabled={busy===item.id} onClick={()=>action(item,'HANDOVER_COMPLETED')} className="rounded-lg bg-emerald-600 px-3 py-2 text-[10px]">Confirm patient handover</button>}
     {hospital&&ownHospital(item.hospital_code)&&item.status==='COMPLETED'&&item.reservation_status==='OCCUPIED'&&<button disabled={busy===item.id} onClick={()=>run(item.id,`/api/incidents/${item.id}/discharge`)} className="rounded-lg border border-white/10 px-3 py-2 text-[10px]">Confirm discharge and free bed</button>}
     {operator&&['REASSIGNMENT_REQUIRED','REJECTED'].includes(item.status)&&<button disabled={busy===item.id} onClick={()=>run(item.id,`/api/incidents/${item.id}/reassign`)} className="rounded-lg bg-blue-500 px-3 py-2 text-[10px]">Find alternative resources</button>}
     {operator&&['ASSIGNED','DISPATCHED','ACCEPTED','EN_ROUTE','ARRIVED_AT_SCENE','REASSIGNMENT_REQUIRED','REJECTED'].includes(item.status)&&<button disabled={busy===item.id} onClick={()=>action(item,'CANCELLED')} className="rounded-lg border border-rose-400/20 px-3 py-2 text-[10px]">Cancel incident</button>}
     <button onClick={()=>history(item.id)} className="rounded-lg border border-white/10 px-3 py-2 text-[10px]">View activity history</button>
    </div>
    {histories[item.id]&&<ol className="mt-3 space-y-1 text-[10px] text-slate-400">{histories[item.id].map((entry,index)=><li key={index}>{new Date(entry.created_at).toLocaleString()} - {entry.to_status} - {entry.actor}{entry.reason?` - ${entry.reason}`:''}</li>)}</ol>}
   </article>
  })}</div>
 </section>
}
