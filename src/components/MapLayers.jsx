import {groupMapItems} from '../utils/mapGroups'
import {useCallback, useEffect, useRef, useState} from 'react'
import {Marker, Popup, Tooltip, useMapEvents} from 'react-leaflet'
import L from 'leaflet'

import {ambulanceIcon, hospitalIcon, pharmacyIcon} from './markers'
import {isGpsFresh, roadSectionBetween} from '../utils/geo'
export function FleetMapLayer({units,sessions,hospitals,gpsLabel,roadRoutes,onSelect}) {
  const [,redraw]=useState(0)
  const map=useMapEvents({zoomend:()=>redraw(value=>value+1),moveend:()=>redraw(value=>value+1)})
  const assignedIds=new Set(sessions.map(session=>String(session.ambulanceId)))
  const visible=units.filter(unit=>map.getBounds().pad(.15).contains(unit.position)||assignedIds.has(String(unit.id)))
  const individual=visible.filter(unit=>assignedIds.has(String(unit.id)))
  const standby=visible.filter(unit=>!assignedIds.has(String(unit.id)))
  const zoom=map.getZoom(),radius=zoom<13?140:zoom<15?100:zoom<16?70:0
  const groups=[...individual.map(unit=>[`unit-${unit.id}`,[unit]]),...groupMapItems(map,standby,unit=>unit.position,radius)]
  return groups.map(([key,group])=>{
    if(group.length>1){
      const position=[group.reduce((sum,unit)=>sum+unit.position[0],0)/group.length,group.reduce((sum,unit)=>sum+unit.position[1],0)/group.length]
      const icon=L.divIcon({className:'resq-marker',html:`<div style="width:32px;height:32px;border-radius:50%;background:#2563eb;border:2px solid white;display:grid;place-items:center;color:white;font-weight:800;box-shadow:0 2px 9px #0008">${group.length}</div>`,iconSize:[32,32],iconAnchor:[16,16]})
      return <Marker key={key} position={position} icon={icon} eventHandlers={{click:()=>map.fitBounds(L.latLngBounds(group.map(unit=>unit.position)),{padding:[50,50],maxZoom:17})}}><Tooltip>{group.length} ambulances - click to expand</Tooltip></Marker>
    }
    const unit=group[0]
    return <MovingAmbulance key={key} unit={unit} eventHandlers={{click:()=>{const session=sessions.find(item=>String(item.ambulanceId)===String(unit.id));if(session)onSelect?.(session.serverId)}}} geometry={(()=>{const s=sessions.find(s=>String(s.ambulanceId)===String(unit.id));return s&&roadRoutes[s.serverId]?.[s.phase==='scene'?'outbound':'hospital']?.coordinates})()} icon={ambulanceIcon} zIndexOffset={sessions.some(s=>String(s.ambulanceId)===String(unit.id))?1400:500} title={unit.name} opacity={isGpsFresh(unit)?1:.7}>
      <Tooltip permanent={assignedIds.has(String(unit.id))||zoom>=14} direction="bottom" offset={[0,8]} className="ambulance-unit-label">{unit.id}</Tooltip>
      <Popup><strong>{unit.name}</strong><br/>{gpsLabel(unit)} - {unit.status} - {unit.battery}% battery
        {sessions.filter(session=>String(session.ambulanceId)===String(unit.id)).map(session=><div key={session.serverId}>Destination: {session.phase==='scene'?'Incident scene':hospitals.find(h=>h.id===session.hospitalId)?.name}</div>)}
      </Popup>
    </MovingAmbulance>
  })
}
export function MapClick({onClick}) { useMapEvents({click:e=>onClick([e.latlng.lat,e.latlng.lng])});return null }
export function MapViewport({onChange}) { const callback=useRef(onChange);useEffect(()=>{callback.current=onChange},[onChange]);const update=useCallback(map=>{const b=map.getBounds();const zoom=map.getZoom();callback.current(zoom,zoom>=11?{south:b.getSouth(),west:b.getWest(),north:b.getNorth(),east:b.getEast()}:null)},[]);const map=useMapEvents({zoomend:e=>update(e.target),moveend:e=>update(e.target)});useEffect(()=>update(map),[map,update]);return null }

export function FacilityMapLayer({facilities}) {
  const [,redraw]=useState(0)
  const map=useMapEvents({zoomend:()=>redraw(n=>n+1),moveend:()=>redraw(n=>n+1)})
  const zoom=map.getZoom(),radius=zoom<13?150:zoom<15?100:zoom<16?65:0
  const visible=[...new Map(facilities.map(f=>[f.id,f])).values()].filter(f=>map.getBounds().pad(.1).contains([f.latitude,f.longitude]))
  const groups=groupMapItems(map,visible,f=>[f.latitude,f.longitude],radius)
  return groups.map(([key,items])=>{
    const f=items[0],hospital=items.some(item=>item.kind==='HOSPITAL')
    const position=[items.reduce((sum,item)=>sum+item.latitude,0)/items.length,items.reduce((sum,item)=>sum+item.longitude,0)/items.length]
    if(items.length>1){
      const hospitals=items.filter(item=>item.kind==='HOSPITAL').length
      const icon=L.divIcon({className:'resq-marker',html:`<div style="width:30px;height:30px;border-radius:50%;background:${hospital?'#be3455':'#16866b'};border:2px solid white;color:white;display:grid;place-items:center;font-size:11px;font-weight:700;box-shadow:0 2px 6px #0004">${items.length}</div>`,iconSize:[30,30],iconAnchor:[15,15]})
      return <Marker key={key} zIndexOffset={400} position={position} icon={icon} eventHandlers={{click:()=>map.fitBounds(L.latLngBounds(items.map(i=>[i.latitude,i.longitude])),{padding:[40,40],maxZoom:17})}}><Tooltip>{hospitals} hospitals ? {items.length-hospitals} pharmacies ? zoom or click to expand</Tooltip></Marker>
    }
    return <Marker key={key} zIndexOffset={800} position={position} icon={hospital?hospitalIcon:pharmacyIcon}><Popup><strong>{f.name}</strong><br/>{hospital?'Hospital':'Pharmacy / medical store'} ? OpenStreetMap<br/>{f.address||'Address not recorded in OpenStreetMap'}<br/>Directory facility: not enrolled for ResQNet allocation. Capacity and specialists unverified.</Popup></Marker>
  })
}
export function MapFocus({selection}) {
 const map=useMapEvents({})
 useEffect(()=>{
  const points=selection?.points?.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))
  if(!points?.length)return
  map.getContainer().scrollIntoView({behavior:'smooth',block:'center'})
  const frame=window.requestAnimationFrame(()=>{map.invalidateSize({pan:false});map.fitBounds(L.latLngBounds(points),{padding:[50,50],maxZoom:16,animate:false})})
  return()=>window.cancelAnimationFrame(frame)
 },[map,selection])
 return null
}

function MovingAmbulance({unit,geometry,children,...props}) {
 const marker=useRef(null),displayed=useRef(unit.position)
 useEffect(()=>{
   const start=displayed.current,end=unit.position
   if(unit.gpsSource!=='DEMO'||!geometry?.length||!marker.current){displayed.current=end;return}
   const path=roadSectionBetween(geometry,start,end)
   const lengths=path.slice(1).map((p,i)=>Math.hypot(p[0]-path[i][0],p[1]-path[i][1])),total=lengths.reduce((a,b)=>a+b,0)
   let frame;const began=window.performance.now()
   const draw=now=>{let remaining=total*Math.min(1,(now-began)/900),index=0;while(index<lengths.length-1&&remaining>lengths[index])remaining-=lengths[index++];const ratio=lengths[index]?Math.min(1,remaining/lengths[index]):1;displayed.current=[path[index][0]+(path[index+1][0]-path[index][0])*ratio,path[index][1]+(path[index+1][1]-path[index][1])*ratio];marker.current?.setLatLng(displayed.current);if(now-began<900)frame=requestAnimationFrame(draw)}
   marker.current.setLatLng(start);frame=requestAnimationFrame(draw)
   return()=>window.cancelAnimationFrame(frame)
 },[unit.position[0],unit.position[1],unit.gpsSource])
 return <Marker ref={marker} position={unit.position} {...props}>{children}</Marker>
}
