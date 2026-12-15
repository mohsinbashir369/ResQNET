import {Fragment} from 'react'
import {Pane, Polyline, Tooltip} from 'react-leaflet'
import {isGpsFresh, roadSectionBetween} from '../utils/geo'
import {routeLegState} from '../utils/routePresentation'

export default function IncidentRoutes({sessions,ambulances,routes}){
 return <Pane name="resqnet-road-routes" style={{zIndex:430}}>{sessions.map(session=>{
  const unit=ambulances.find(a=>String(a.id)===String(session.ambulanceId))
  return ['outbound','hospital'].map(leg=>{
   const route=routes[session.serverId]?.[leg],state=routeLegState(session.status,leg,isGpsFresh(unit))
   if(state==='hidden'||state==='completed'||!Array.isArray(route?.coordinates)||route.coordinates.length<2)return null
   const points=state==='active'&&route.remainingCoordinates?.length>=2?route.remainingCoordinates:state==='active'&&unit?.position?roadSectionBetween(route.coordinates,unit.position,route.coordinates.at(-1)):route.coordinates
   const opacity=state==='planned'?(leg==='hospital'?.55:.75):1
   return <Fragment key={`${session.serverId}-${leg}-${state}`}>
    <Polyline positions={points} interactive={false} pathOptions={{color:'#ffffff',weight:state==='planned'?6:8,opacity:.8,lineCap:'round',lineJoin:'round',className:'resq-route-halo'}}/>
    <Polyline positions={points} pathOptions={{color:leg==='outbound'?'#FF1744':'#A855F7',weight:state==='planned'?3:5,opacity,dashArray:state==='planned'?'10 8':undefined,lineCap:'round',lineJoin:'round',className:`resq-route resq-route-${leg} resq-route-${state} resq-incident-${session.serverId}`}}>
     <Tooltip>{session.id} · {leg==='outbound'?'Ambulance to incident':'Incident to hospital'} · {state}{!isGpsFresh(unit)&&state==='planned'?' · last known vehicle position':''}</Tooltip>
    </Polyline>
   </Fragment>
  })
 })}</Pane>
}
