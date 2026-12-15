import {useCallback, useEffect, useMemo, useRef, useState} from 'react'

import {Activity, Ambulance, Bell, Check, ChevronDown, ChevronRight, Hospital, LockKeyhole, LogOut, MapPin, Radio, Siren, X} from 'lucide-react'

import {CITIES} from './constants/config'
import {apiRequest} from './services/api'
import {isGpsFresh, distanceKm} from './utils/geo'

import {Badge} from './components/DashboardCards'

import {useCoordination} from './hooks/useCoordination'
import WorkflowPanel from './components/WorkflowPanel'
import NotificationInbox from './components/NotificationInbox'
import RecommendationPreview from './components/RecommendationPreview'
import DispatcherDashboard from './components/DispatcherDashboard'
import HospitalPortal from './components/HospitalPortal'
import ParamedicPortal from './components/ParamedicPortal'
import {useLiveUpdates} from './hooks/useLiveUpdates'
import AuthenticationModal from './components/AuthenticationModal'
import TelemetryPortal from './components/TelemetryPortal'
export default function App() {
  const [city,setCity]=useState('Bengaluru'),[page,setPage]=useState('Dispatcher'),[filterType,setFilterType]=useState('All')
  const [hospitals,setHospitals]=useState([]),[ambulances,setAmbulances]=useState([])
  const [mapFacilities,setMapFacilities]=useState([]),[facilityStatus,setFacilityStatus]=useState('Zoom in to load nearby OpenStreetMap facilities'),[facilityFetchedAt,setFacilityFetchedAt]=useState(null),[mapZoom,setMapZoom]=useState(11),[mapBounds,setMapBounds]=useState(null)
  const [recommendedUnit,setRecommendedUnit]=useState(null)
  const [reports,setReports]=useState([]),[incidentAlerts,setIncidentAlerts]=useState([]),[selectedReport,setSelectedReport]=useState(null),[reportBusy,setReportBusy]=useState(false)
  const seenReports=useRef(new Set()),reportLock=useRef(false)
  const announceReport=useCallback(report=>{
    if(seenReports.current.has(report.id))return
    seenReports.current.add(report.id)
    setIncidentAlerts(items=>[...items,{...report,expiresAt:Date.now()+7000}].slice(-3))
  },[])
  useEffect(()=>{
    if(!incidentAlerts.length)return
    const delay=Math.max(0,Math.min(...incidentAlerts.map(item=>item.expiresAt))-Date.now())
    const timer=window.setTimeout(()=>setIncidentAlerts(items=>items.filter(item=>item.expiresAt>Date.now())),delay)
    return()=>window.clearTimeout(timer)
  },[incidentAlerts])
  const [mapFocus,setMapFocus]=useState(null)
  const [draftVisible,setDraftVisible]=useState(false)
  const [incident,setIncident]=useState({type:'Medical emergency',triage:'Critical',requiresIcu:true,specialty:'',advancedSupport:false,lat:'12.9716',lng:'77.5946',notes:''}),[incidents,setIncidents]=useState([])
  const [clock,setClock]=useState(new Date()),[toast,setToast]=useState(''),[auth,setAuth]=useState(null),[loginOpen,setLoginOpen]=useState(false),[loginRole,setLoginRole]=useState('Hospital Administrator'),[user,setUser]=useState(null),[loginName,setLoginName]=useState(''),[loginPass,setLoginPass]=useState(''),[gpsLoading,setGpsLoading]=useState(false)
  const [telemetry,setTelemetry]=useState(()=>[{time:new Date().toLocaleTimeString(),type:'INFO',message:'RESQNET client initialized - connecting to API'}])
  const [apiStatus,setApiStatus]=useState('Connecting'),[token,setToken]=useState(()=>localStorage.getItem('resqnet-token'))
  const coordination=useCoordination(city,token)
  const [inboxOpen,setInboxOpen]=useState(false)
  const wsStatus=useLiveUpdates(city,token,setAmbulances,coordination.scope?.role)
  const ownsHospital=code=>coordination.scope?.role==='SYSTEM_ADMIN'||coordination.scope?.resources.some(item=>item.city===city&&item.hospital_code===code)
  useEffect(()=>{const expired=()=>{localStorage.removeItem('resqnet-token');setToken(null);setUser(null);setApiStatus('Session expired')};window.addEventListener('resqnet-session-expired',expired);return()=>window.removeEventListener('resqnet-session-expired',expired)},[])
  useEffect(()=>{
    setReports([]);setSelectedReport(null);setIncidentAlerts([])
    if(!token||!['DISPATCHER','SYSTEM_ADMIN'].includes(coordination.scope?.role))return
    let disposed=false,busy=false
    const poll=async()=>{
      if(busy)return;busy=true
      try{const rows=await apiRequest(`/api/zones/${encodeURIComponent(city)}/reports`);if(!disposed){setReports(rows);rows.forEach(announceReport);setSelectedReport(current=>current&&rows.some(item=>item.id===current.id)?current:null)}}
      catch(error){console.warn('Incident inbox refresh failed:',error.message)}finally{busy=false}
    }
    poll();const timer=window.setInterval(poll,2000)
    return()=>{disposed=true;window.clearInterval(timer)}
  },[city,token,announceReport,coordination.scope?.role])
  const [roadRoutes,setRoadRoutes]=useState({}),[demoGps,setDemoGps]=useState(false)
  const routeRequestId=useRef(new Map()),lastRouteRequest=useRef(new Map())
  const center=CITIES[city].center
  const activeDispatchSessions=useMemo(()=>incidents.filter(x=>!['COMPLETED','CANCELLED','HANDOVER_COMPLETED','REASSIGNMENT_REQUIRED','REJECTED'].includes(x.status)).map(x=>({...x,phase:['TRANSPORTING','ARRIVED_AT_HOSPITAL'].includes(x.status)?'transport':'scene',hospitalPosition:x.hospitalPosition||hospitals.find(h=>h.id===x.hospitalId)?.position})),[incidents,hospitals])
  useEffect(()=>{const statuses=new Map(coordination.incidents.map(i=>[i.id,i.status]));setIncidents(old=>old.map(i=>statuses.has(i.serverId)&&!['COMPLETED','CANCELLED'].includes(i.status)?{...i,status:statuses.get(i.serverId)}:i))},[coordination.incidents])
  useEffect(()=>{const active=new Set(activeDispatchSessions.map(s=>s.serverId));setRoadRoutes(old=>Object.fromEntries(Object.entries(old).filter(([id])=>active.has(id))));for(const id of routeRequestId.current.keys())if(!active.has(id)){routeRequestId.current.delete(id);lastRouteRequest.current.delete(id)}},[activeDispatchSessions.map(s=>s.serverId).join('|')])
  useEffect(()=>{const changed=event=>setIncidents(old=>old.map(i=>i.serverId===event.detail.id?{...i,status:event.detail.status}:i));window.addEventListener('resqnet-incident-transition',changed);return()=>window.removeEventListener('resqnet-incident-transition',changed)},[])
  const routeInputsKey=activeDispatchSessions.map(s=>{const a=ambulances.find(x=>x.id===s.ambulanceId);return `${s.serverId}:${s.phase}:${a?.position.join(',')}:${a?.locationUpdatedAt||''}`}).join('|')
  const notify=useCallback(msg=>{setToast(msg);window.setTimeout(()=>setToast(''),3200)},[])
  useEffect(()=>{setHospitals([]);setAmbulances([]);setIncidents([]);setRoadRoutes({});setDemoGps(false);setApiStatus('Connecting');setIncident(i=>({...i,lat:center[0].toFixed(4),lng:center[1].toFixed(4)}))},[city])
  useEffect(()=>{let active=true;setMapFacilities([]);setFacilityStatus('Zoom in to load nearby OpenStreetMap facilities');return()=>{active=false}},[city])
  useEffect(()=>{if(!mapBounds)return;let active=true;const timer=window.setTimeout(()=>{setFacilityStatus('Loading hospitals in this map area');const params=new URLSearchParams(Object.entries(mapBounds).map(([k,v])=>[k,String(v)]));apiRequest(`/api/zones/${encodeURIComponent(city)}/facilities?${params}`).then(rows=>{if(!active)return;setMapFacilities(rows);setFacilityFetchedAt(new Date());setFacilityStatus(rows.length?'OpenStreetMap facilities for this area':'No mapped facilities in this area')}).catch(()=>{if(active)setFacilityStatus('Facility source unavailable; try refresh')})},800);return()=>{active=false;window.clearTimeout(timer)}},[city,mapBounds])
  useEffect(()=>{if(!token){setUser(null);return}apiRequest('/api/me').then(me=>setUser({name:me.username,role:me.role==='HOSPITAL_ADMIN'?'Hospital Administrator':me.role==='PARAMEDIC'?'Paramedic':me.role})).catch(()=>{localStorage.removeItem('resqnet-token');setToken(null);setUser(null)})},[token])
  useEffect(()=>{const t=window.setInterval(()=>setClock(new Date()),1000);return()=>window.clearInterval(t)},[])
  useEffect(()=>{
    if(!activeDispatchSessions.length)return
    const route=(from,to)=>apiRequest(`/api/routes?fromLat=${from[0]}&fromLon=${from[1]}&toLat=${to[0]}&toLon=${to[1]}`)
    for(const session of activeDispatchSessions){
      const amb=ambulances.find(a=>a.id===session.ambulanceId),hospital=hospitals.find(h=>h.id===session.hospitalId)
      if(!amb||!hospital||!session.hospitalPosition)continue
      if(!isGpsFresh(amb))continue
      if(amb.gpsSource==='DEMO'&&['EN_ROUTE','TRANSPORTING'].includes(session.status)){
        apiRequest(`/api/incidents/${session.serverId}/demo-route`).then(route=>{if(!route.coordinates)return;setRoadRoutes(old=>({...old,[session.serverId]:{[session.phase==='scene'?'outbound':'hospital']:route,updatedAt:Date.now(),loading:false}}))}).catch(()=>{})
        continue
      }
      const origin=amb.position
      const key=`${session.serverId}:${session.phase}`,now=Date.now(),previous=lastRouteRequest.current.get(session.serverId)||{key:'',origin:null,time:0}
      const moved=previous.origin&&distanceKm(previous.origin,origin)>.2,isNew=previous.key!==key
      if(!isNew&&(!moved||now-previous.time<20000))continue
      lastRouteRequest.current.set(session.serverId,{key,origin,time:now})
      const seq=(routeRequestId.current.get(session.serverId)||0)+1
      routeRequestId.current.set(session.serverId,seq)
      setRoadRoutes(prev=>({...prev,[session.serverId]:{...prev[session.serverId],loading:true,error:''}}))
      const outboundPromise=session.phase==='scene'?route(origin,session.position):Promise.resolve(null)
      const hospitalFrom=session.phase==='transport'?origin:session.position
      Promise.all([outboundPromise,route(hospitalFrom,session.hospitalPosition)]).then(([outbound,patientRoute])=>{
        if(seq!==routeRequestId.current.get(session.serverId))return
        setRoadRoutes(prev=>({...prev,[session.serverId]:{outbound:outbound||prev[session.serverId]?.outbound||null,hospital:patientRoute,loading:false,error:'',updatedAt:Date.now()}}))
      }).catch(err=>{
        if(seq===routeRequestId.current.get(session.serverId))setRoadRoutes(prev=>({...prev,[session.serverId]:{...prev[session.serverId],loading:false,error:err.message||'Road routing is currently unavailable.'}}))
      })
    }
  },[routeInputsKey,city,hospitals])
  useEffect(()=>{let active=true,busy=false;const poll=()=>{if(busy)return;busy=true;return apiRequest(`/api/zones/${encodeURIComponent(city)}/bootstrap`).then(data=>{if(!active)return;setApiStatus('Connected');setDemoGps(data.ambulances.some(a=>a.gpsSource==='DEMO'&&isGpsFresh(a)));setAmbulances(data.ambulances.map(a=>({id:a.id,name:a.name,position:[a.latitude,a.longitude],status:a.status,battery:a.battery,heading:a.heading,locationUpdatedAt:a.locationUpdatedAt,gpsSource:a.gpsSource||'SEED'})));setHospitals(data.hospitals.map(h=>({dataSource:'SIMULATED',id:h.id,name:h.name,position:[h.latitude,h.longitude],totalBeds:h.totalBeds,icuBeds:h.icuBeds,flags:{trauma:h.trauma,cardiac:h.cardiac,stroke:h.stroke,burns:h.burns,obstetric:h.obstetric},ttl:h.lockTtlSeconds})));const byId=Object.fromEntries(data.hospitals.map(h=>[h.id,[h.latitude,h.longitude]]));setIncidents(old=>data.incidents.map(x=>({id:x.incidentNumber,serverId:x.id,position:[x.latitude,x.longitude],type:x.type,triage:x.triage,notes:x.notes,createdAt:new Date(x.createdAt),ambulanceId:x.ambulanceId,hospitalId:x.hospitalId,hospitalPosition:byId[x.hospitalId],status:old.find(i=>i.serverId===x.id&&['COMPLETED','CANCELLED'].includes(i.status))?.status||x.status}))) }).catch(()=>{if(active)setApiStatus('Offline')}).finally(()=>{busy=false})};poll();window.addEventListener('resqnet-update',poll);const t=window.setInterval(poll,3000);return()=>{active=false;window.clearInterval(t);window.removeEventListener('resqnet-update',poll)}},[city,token])
  useEffect(()=>{if(!token||!['DISPATCHER','SYSTEM_ADMIN'].includes(coordination.scope?.role))return;let active=true;const refresh=()=>apiRequest('/api/telemetry').then(rows=>{if(active&&rows.length)setTelemetry(rows.slice(0,40).map(e=>({time:e.time,type:e.type,message:e.message}))) }).catch(()=>{});refresh();const t=window.setInterval(refresh,5000);return()=>{active=false;window.clearInterval(t)}},[apiStatus,token,coordination.scope?.role])
  const onMapClick=useCallback(p=>{setDraftVisible(true);setIncident(v=>({...v,lat:p[0].toFixed(6),lng:p[1].toFixed(6)}))},[])
  const incidentPos=useMemo(()=>{const lat=Number(incident.lat),lng=Number(incident.lng);return incident.lat.trim()!==''&&incident.lng.trim()!==''&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?[lat,lng]:null},[incident.lat,incident.lng])
  useEffect(()=>{if(!incidentPos){setRecommendedUnit(null);return}let active=true;const timer=window.setTimeout(()=>apiRequest(`/api/zones/${encodeURIComponent(city)}/ambulance-recommendation?latitude=${incidentPos[0]}&longitude=${incidentPos[1]}&advancedSupport=${Boolean(incident.advancedSupport)}`,{token:''}).then(value=>{if(active)setRecommendedUnit(value)}).catch(()=>{if(active)setRecommendedUnit(null)}),450);return()=>{active=false;window.clearTimeout(timer)}},[city,incidentPos?.[0],incidentPos?.[1],incident.advancedSupport])
  const remainingEta=session=>{const a=ambulances.find(unit=>unit.id===session.ambulanceId);if(!isGpsFresh(a))return null;if(['ARRIVED_AT_SCENE','ARRIVED_AT_HOSPITAL'].includes(session.status))return 0;const r=roadRoutes[session.serverId],route=session.phase==='scene'?r?.outbound:r?.hospital;return route?Math.max(0,route.durationSeconds-(['EN_ROUTE','TRANSPORTING'].includes(session.status)?Math.floor((Date.now()-(r.updatedAt||Date.now()))/1000):0)):null}
  const ambulancePosition=a=>a.position
  const visibleAmbulances=ambulances.filter(a=>Array.isArray(a.position)&&a.position.length===2&&a.position.every(Number.isFinite)&&Math.abs(a.position[0])<=90&&Math.abs(a.position[1])<=180)
  const gpsLabel=a=>a.gpsSource==='LIVE'?(isGpsFresh(a)?'LIVE GPS':'OFFLINE - last known position'):a.gpsSource==='DEMO'?(isGpsFresh(a)?'DEMO GPS':'DEMO - updates paused'):'DEMO - standby position'
  const liveAmbulances=useMemo(()=>ambulances.filter(a=>isGpsFresh(a)),[ambulances,clock])
  const nearestAmb=incidentPos?(liveAmbulances.find(a=>a.id===recommendedUnit?.unitNumber&&a.status==='AVAILABLE')||liveAmbulances.filter(a=>a.status==='AVAILABLE').sort((a,b)=>distanceKm(a.position,incidentPos)-distanceKm(b.position,incidentPos))[0]):null
  const selectCity=value=>setCity(value)
  const detectGps=()=>{if(!navigator.geolocation){notify('GPS is not available in this browser.');return}setGpsLoading(true);navigator.geolocation.getCurrentPosition(p=>{setGpsLoading(false);setDraftVisible(true);setIncident(v=>({...v,lat:p.coords.latitude.toFixed(6),lng:p.coords.longitude.toFixed(6)}));notify('GPS location pinned to the incident form.')},()=>{setGpsLoading(false);notify('Location permission was unavailable. Select a point on the map instead.')},{enableHighAccuracy:true,timeout:10000})}
  const refreshFacilities=async()=>{if(!mapBounds){notify('Zoom to level 11 or closer to load facilities for that area.');return}setFacilityStatus('Refreshing OpenStreetMap data');try{const params=new URLSearchParams(Object.entries(mapBounds).map(([k,v])=>[k,String(v)]));params.set('refresh','true');const rows=await apiRequest(`/api/zones/${encodeURIComponent(city)}/facilities?${params}`);setMapFacilities(rows);setFacilityFetchedAt(new Date());setFacilityStatus(rows.length?'OpenStreetMap facilities for this area':'No mapped facilities in this area')}catch{setFacilityStatus('Facility source unavailable; try again')}}
  const reportIncident=async e=>{
    e.preventDefault()
    if(reportLock.current)return
    if(!token){setAuth('Dispatcher');setLoginRole('Dispatcher');setLoginOpen(true);notify('Sign in to report an incident.');return}
    if(!incidentPos){notify('Enter a valid incident location first.');return}
    reportLock.current=true;setReportBusy(true)
    try{
      const report=await apiRequest(`/api/zones/${encodeURIComponent(city)}/reports`,{method:'POST',body:JSON.stringify({type:incident.type,triage:incident.triage,latitude:incidentPos[0],longitude:incidentPos[1],notes:incident.notes||null,requiresIcu:incident.requiresIcu,specialty:incident.specialty||null,advancedSupport:incident.advancedSupport})})
      setReports(items=>[report,...items.filter(item=>item.id!==report.id)]);setDraftVisible(false);announceReport(report)
    }catch(error){notify(error.message||'Could not report incident.')}finally{reportLock.current=false;setReportBusy(false)}
  }
  const allocateReport=async report=>{
    if(reportLock.current)return
    reportLock.current=true;setReportBusy(true)
    try{
      const result=await apiRequest(`/api/reports/${report.id}/allocate`,{method:'POST'})
      const hospital=hospitals.find(h=>h.id===result.hospitalId)
      const record={id:result.incidentNumber,serverId:result.id,position:[result.latitude,result.longitude],type:result.type,triage:result.triage,notes:result.notes,createdAt:new Date(result.createdAt),ambulanceId:result.ambulanceId,hospitalId:result.hospitalId,hospitalPosition:hospital?.position,status:result.status}
      setIncidents(items=>[record,...items.filter(item=>item.serverId!==record.serverId)])
      setAmbulances(items=>items.map(unit=>unit.id===result.ambulanceId?{...unit,status:'DISPATCHED'}:unit))
      setReports(items=>items.filter(item=>item.id!==report.id));setIncidentAlerts(items=>items.filter(item=>item.id!==report.id));setSelectedReport(null);setPage('Dispatcher')
      notify(`Rescue Unit ${result.ambulanceId} allocated to ${report.latitude.toFixed(4)}, ${report.longitude.toFixed(4)}. Receiving hospital: ${hospital?.name||result.hospitalId}.`)
    }catch(error){notify(error.message||'Allocation failed; the report remains in your inbox.')}finally{reportLock.current=false;setReportBusy(false)}
  }
  const advanceDispatch=()=>document.querySelector('[aria-label="Operational workflow"]')?.scrollIntoView({behavior:'smooth'})
  const changeCapacity=async(h,delta)=>{const icuBeds=Math.max(0,h.icuBeds+delta);try{await apiRequest(`/api/zones/${encodeURIComponent(city)}/hospitals/${h.id}/capacity`,{method:'PATCH',body:JSON.stringify({icuBeds})});setHospitals(prev=>prev.map(x=>x.id===h.id?{...x,icuBeds}:x));notify(`${h.name} capacity updated.`)}catch(err){notify(err.message||'Capacity update failed.')}}
  const changeReceiving=async hospital=>{try{const cap=coordination.capacity.find(item=>item.code===hospital.id);await apiRequest(`/api/zones/${encodeURIComponent(city)}/hospitals/${hospital.id}/accepting`,{method:'PATCH',body:JSON.stringify({accepting:!cap?.accepting})});coordination.refresh();notify('Hospital receiving status updated.')}catch(error){notify(error.message)}}
  const changeSpecialist=async(h,specialty,available)=>{try{await apiRequest(`/api/zones/${encodeURIComponent(city)}/hospitals/${h.id}/readiness`,{method:'PATCH',body:JSON.stringify({specialty,available})});setHospitals(prev=>prev.map(x=>x.id===h.id?{...x,flags:{...x.flags,[specialty]:available}}:x));notify(`${h.name}: ${specialty} service ${available?'available':'unavailable'}.`)}catch(err){notify(err.message||'Specialist availability update failed.')}}
  const openProtected=async target=>{
    let role=coordination.scope?.role
    if(token&&!role){try{role=(await apiRequest('/api/me/resources')).role}catch{}}
    const permitted=role==='SYSTEM_ADMIN'||target==='Hospital Portal'&&role==='HOSPITAL_ADMIN'||target==='Paramedic Field'&&role==='PARAMEDIC'||target==='Repo Code & Telemetry'&&role==='DISPATCHER'
    if(token&&permitted){setLoginOpen(false);setPage(target);return}
    setLoginRole(target==='Hospital Portal'?'Hospital Administrator':target==='Paramedic Field'?'Paramedic':'Dispatcher');setLoginOpen(true);setAuth(target)
  }
  const login=async e=>{
    e.preventDefault();if(!loginName.trim()||!loginPass){notify('Enter your API account and password.');return}
    const roles={'Hospital Administrator':'HOSPITAL_ADMIN',Paramedic:'PARAMEDIC',Dispatcher:'DISPATCHER','System Administrator':'SYSTEM_ADMIN'}
    try{
      const session=await apiRequest('/api/auth/login',{method:'POST',token:'',body:JSON.stringify({username:loginName.trim(),password:loginPass,role:roles[loginRole]})})
      const role=Object.keys(roles).find(label=>roles[label]===session.role)
      const allowed=session.role==='SYSTEM_ADMIN'||!auth||auth==='Dispatcher'&&session.role==='DISPATCHER'||auth==='Hospital Portal'&&session.role==='HOSPITAL_ADMIN'||auth==='Paramedic Field'&&session.role==='PARAMEDIC'||auth==='Repo Code & Telemetry'&&session.role==='DISPATCHER'
      if(!allowed){await apiRequest('/api/auth/logout',{method:'POST',token:session.accessToken});notify('This role does not have access to the selected portal.');return}
      localStorage.setItem('resqnet-token',session.accessToken);setToken(session.accessToken);setUser({name:session.username,role});setLoginOpen(false);setLoginPass('');setLoginName('');setPage(auth||'Dispatcher');setAuth(null);notify(`${role} portal unlocked.`)
    }catch(error){notify(error.message)}
  }
  const logout=async()=>{try{await apiRequest('/api/auth/logout',{method:'POST'})}catch{}localStorage.removeItem('resqnet-token');setToken(null);setUser(null);setPage('Dispatcher');notify('Protected portal locked.')}
  const nav=[{label:'Dispatcher',icon:Activity},{label:'Hospital Portal',icon:Hospital,protected:true},{label:'Paramedic Field',icon:Ambulance,protected:true},{label:'Repo Code & Telemetry',icon:Radio,protected:true}]
  const visibleIncidents=incidents.filter(i=>!['COMPLETED','CANCELLED'].includes(i.status)&&(filterType==='All'||i.triage===filterType))
  const mapHeight='h-[390px] lg:h-[430px]'
  const portalContext={city,page,user,setPage,openProtected,visibleAmbulances,ambulancePosition,incidents,hospitals,ambulances,activeDispatchSessions,visibleIncidents,filterType,setFilterType,demoGps,liveAmbulances,mapFacilities,facilityStatus,mapZoom,setMapZoom,apiStatus,remainingEta,nearestAmb,setLoginRole,setLoginOpen,setAuth,notify,token,setDemoGps,setRoadRoutes,center,mapHeight,draftVisible,onMapClick,setMapBounds,incidentPos,roadRoutes,setIncident,incident,gpsLoading,detectGps,refreshFacilities,reportIncident,reportBusy,reports,setSelectedReport,advanceDispatch,coordination,ownsHospital,changeCapacity,changeSpecialist,changeReceiving,gpsLabel,wsStatus,mapFocus,setMapFocus}
  return <div className="min-h-screen app-shell text-slate-100">
    <header className="sticky top-0 z-[1000] border-b border-white/[.07] glass-header backdrop-blur-xl"><div className="mx-auto flex h-[68px] max-w-[1600px] items-center justify-between px-5 lg:px-8"><div className="flex items-center gap-3"><div className="relative grid h-10 w-10 place-items-center rounded-xl border border-blue-400/20 bg-blue-500/10 text-blue-300"><Siren size={21}/><span className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-pulse rounded-full border-2 border-[#08111f] bg-emerald-400"/></div><div><div className="text-[15px] font-black tracking-[.12em]">RESQ<span className="text-blue-400">NET</span></div><div className="text-[9px] font-semibold uppercase tracking-[.19em] text-slate-500">Emergency response network</div></div><div className="ml-5 hidden h-8 w-px bg-white/10 md:block"/><div className="ml-4 hidden items-center gap-2 md:flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400"/><span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">{apiStatus==='Connected'?'API connected':apiStatus==='Offline'?'API offline':'Connecting…'}</span></div></div><div className="flex items-center gap-3"><div className="hidden text-right sm:block"><div className="font-mono text-sm font-semibold tabular-nums text-slate-200">{clock.toLocaleTimeString('en-IN',{hour12:false})}</div><div className="text-[9px] uppercase tracking-widest text-slate-500">IST · LIVE</div></div><div className="h-7 w-px bg-white/10"/><label className="flex items-center gap-2 rounded-lg border border-white/[.08] bg-white/[.03] px-3 py-2"><MapPin size={13} className="text-blue-300"/><select value={city} onChange={e=>selectCity(e.target.value)} aria-label="Active city zone" className="max-w-28 bg-transparent text-xs font-semibold text-slate-200 outline-none">{Object.keys(CITIES).map(c=><option key={c} className="bg-[#101b2c]">{c}</option>)}</select><ChevronDown size={12} className="text-slate-500"/></label><button onClick={()=>reports.length?setSelectedReport(reports[0]):setInboxOpen(value=>!value)} aria-label="Notifications" className="relative grid h-9 w-9 place-items-center rounded-lg border border-white/[.08] text-slate-400 hover:bg-white/5"><Bell size={16}/><i className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-rose-400"/></button><div className="hidden items-center gap-2 rounded-full border border-white/[.08] bg-white/[.03] py-1 pl-1 pr-3 sm:flex"><div className="grid h-7 w-7 place-items-center rounded-full bg-indigo-400/15 text-[10px] font-bold text-indigo-200">{user?user.name.slice(0,2).toUpperCase():'OP'}</div><div><div className="text-[10px] font-semibold">{user?.name||'Operations'}</div><div className="text-[9px] text-slate-500">{user?.role||'Control room'}</div></div></div></div></div>
      <nav className="mx-auto flex max-w-[1600px] gap-1 overflow-x-auto px-5 lg:px-8">{nav.map(({label,icon:Icon,protected:locked},i)=><button key={label} onClick={()=>locked?openProtected(label):setPage(label)} className={`relative flex shrink-0 items-center gap-2 px-4 py-3 text-xs font-semibold transition ${page===label?'text-blue-300':'text-slate-500 hover:text-slate-200'}`}><Icon size={14}/>{label}{locked&&<LockKeyhole size={10} className="text-slate-600"/>}{page===label&&<span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-blue-400"/>}</button>)}</nav>
    </header>

    <main className="mx-auto max-w-[1600px] px-5 py-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.18em] text-slate-500"><span>Operations</span><ChevronRight size={11}/><span className="text-slate-300">{page}</span><span className="mx-1 text-slate-700">/</span><span className="text-blue-300">{city} zone</span></div><h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[28px]">{page==='Dispatcher'?'Emergency dispatch center':page==='Hospital Portal'?'Hospital triage portal':page==='Paramedic Field'?'Field response fleet':'Infrastructure telemetry'}</h1><p className="mt-1.5 text-xs text-slate-500">{page==='Dispatcher'?'Coordinate rapid response and monitor active street routes.':page==='Hospital Portal'?'Review receiving capacity and clinical readiness across the zone.':page==='Paramedic Field'?'Live vehicle health, assignment status, and destination routing.':'Street routes, ambulance GPS, and system event telemetry.'}</p></div><div className="flex items-center gap-2"><Badge color={apiStatus==='Connected'?'green':'amber'}>{apiStatus==='Connected'?'ZONE ONLINE':apiStatus}</Badge>{user&&page!=='Dispatcher'&&<button onClick={logout} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[10px] font-semibold text-slate-400 hover:bg-white/5"><LogOut size={12}/>Lock portal</button>}</div></div>

      {page==='Dispatcher'&&<DispatcherDashboard context={portalContext}/>}

      {page==='Hospital Portal'&&<HospitalPortal context={portalContext}/>}

      {page==='Paramedic Field'&&<ParamedicPortal context={portalContext}/>}

      {page==='Repo Code & Telemetry'&&<TelemetryPortal context={{coordination,telemetry,hospitals,wsStatus,city,ambulances,notify}}/>}

      {token&&<WorkflowPanel coordination={coordination} city={city} page={page} notify={notify} roadRoutes={roadRoutes}/>}
    </main>

    <footer className="mx-auto mt-2 flex max-w-[1600px] flex-wrap items-center justify-between gap-2 border-t border-white/[.06] px-5 py-4 text-[9px] text-slate-600 lg:px-8"><div className="flex items-center gap-2"><Siren size={11} className="text-blue-400"/>RESQNET <span className="text-slate-700">-</span> Emergency Support & Ambulance Tracking</div><div className="flex items-center gap-3"><span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400"/>Demo environment</span><span>© {new Date().getFullYear()} RESQNET</span></div></footer>
    <div className="fixed right-4 top-20 z-[1600] w-[calc(100%-2rem)] max-w-sm space-y-2" aria-live="polite" aria-label="New incident notifications">
      {incidentAlerts.map(alert=><button key={alert.id} onClick={()=>{setSelectedReport(alert);setIncidentAlerts(items=>items.filter(item=>item.id!==alert.id))}} className="block w-full rounded-xl border border-rose-400/40 bg-slate-900 p-4 text-left shadow-2xl hover:border-rose-300">
        <div className="flex items-center gap-2 text-sm font-bold text-rose-300"><Siren size={17}/>New incident: {alert.type}</div>
        <p className="mt-2 text-xs text-slate-200">At {alert.latitude.toFixed(5)}, {alert.longitude.toFixed(5)} ({alert.city})</p>
        <p className="mt-2 text-xs text-blue-300">Click to review and allocate an ambulance</p>
      </button>)}
    </div>
    {selectedReport&&<div className="fixed inset-0 z-[1900] grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Allocate emergency ambulance">
      <section className="w-full max-w-md rounded-2xl border border-blue-300/20 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between"><h2 className="font-bold text-rose-300">Incident dispatch inbox ({reports.length})</h2><button aria-label="Close incident review" onClick={()=>setSelectedReport(null)}><X size={18}/></button></div>
        <p className="mt-4 font-semibold">{selectedReport.type} - {selectedReport.triage}</p>
        <p className="mt-2 text-sm text-slate-300">Location: {selectedReport.latitude.toFixed(5)}, {selectedReport.longitude.toFixed(5)} ({selectedReport.city})</p>
        <p className="mt-2 text-xs text-slate-400">{selectedReport.notes||'No additional access notes supplied.'}</p>
        <RecommendationPreview report={selectedReport}/><p className="mt-3 text-xs text-slate-400">Selects an available GPS unit by road travel time and a hospital with the required specialist service and a bed.</p>
        <button disabled={reportBusy} onClick={()=>allocateReport(selectedReport)} className="mt-5 w-full rounded-lg bg-blue-500 px-4 py-3 text-sm font-bold disabled:opacity-50">{reportBusy?'Allocating...':'Allocate nearest available ambulance'}</button>
        {reports.length>1&&<select aria-label="Other pending incidents" value={selectedReport.id} onChange={event=>setSelectedReport(reports.find(item=>item.id===event.target.value))} className="mt-3 w-full rounded-lg bg-slate-800 p-2 text-xs">{reports.map(report=><option key={report.id} value={report.id}>{report.type} at {report.latitude.toFixed(3)}, {report.longitude.toFixed(3)}</option>)}</select>}
      </section>
    </div>}
    {inboxOpen&&<NotificationInbox items={coordination.notifications} onClose={()=>setInboxOpen(false)} onRefresh={coordination.refresh} notify={notify} onIncident={()=>{setInboxOpen(false);document.querySelector('[aria-label="Operational workflow"]')?.scrollIntoView({behavior:'smooth'})}}/>}
    {toast&&<div role="status" className="fixed bottom-5 left-1/2 z-[1500] flex -translate-x-1/2 items-center gap-2 rounded-lg border border-white/10 bg-[#152238] px-4 py-3 text-xs text-slate-200 shadow-2xl"><Check size={14} className="text-emerald-300"/>{toast}</div>}
    <AuthenticationModal loginOpen={loginOpen} auth={auth} setLoginOpen={setLoginOpen} setAuth={setAuth} loginRole={loginRole} setLoginRole={setLoginRole} loginName={loginName} setLoginName={setLoginName} loginPass={loginPass} setLoginPass={setLoginPass} login={login}/>

  </div>
}
