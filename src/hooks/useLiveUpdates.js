import {useEffect, useState} from 'react'
export function useLiveUpdates(city,token,setAmbulances,role){
 const [wsStatus,setWsStatus]=useState('Disconnected')
  useEffect(()=>{
    if(!token||!role)return
    let disposed=false,socket=null,retryTimer=null,attempts=0
    const received=new Set()
    const connect=()=>{
      if(disposed)return
      const scheme=window.location.protocol==='https:'?'wss':'ws'
      const current=new WebSocket(`${scheme}://${window.location.host}/ws`)
      socket=current
      let heartbeat=null,connected=false
      const clearHeartbeat=()=>{if(heartbeat!==null){window.clearInterval(heartbeat);heartbeat=null}}
      const handshake=window.setTimeout(()=>{if(!connected&&current.readyState<2)current.close(1000,'Connection timeout')},10000)
      current.onopen=()=>{
        if(disposed){current.close(1000,'Portal closed');return}
        current.send(`CONNECT\naccept-version:1.2\nhost:resqnet\nauthorization:Bearer ${token}\nheart-beat:10000,10000\n\n\0`)
      }
      current.onmessage=event=>{
        if(disposed)return
        for(const raw of String(event.data).split('\0')){
          const frame=raw.replace(/^\n+/,''),boundary=frame.indexOf('\n\n')
          if(boundary<0)continue
          const command=frame.slice(0,boundary).split('\n')[0].trim()
          if(command==='CONNECTED'){
            connected=true;attempts=0;window.clearTimeout(handshake);setWsStatus('Connected')
            current.send('SUBSCRIBE\nid:coordination\ndestination:/user/queue/events\nack:auto\n\n\0')
            if(['DISPATCHER','SYSTEM_ADMIN'].includes(role))current.send(`SUBSCRIBE\nid:fleet\ndestination:/topic/zones/${city}/ambulances\nack:auto\n\n\0`)
            clearHeartbeat()
            heartbeat=window.setInterval(()=>{if(current.readyState===WebSocket.OPEN)current.send('\n')},10000)
            continue
          }
          if(command==='ERROR'){console.warn('RESQNET live updates rejected the session. Sign in again if reconnecting fails.');current.close(1000,'STOMP error');continue}
          if(command!=='MESSAGE')continue
          try{const update=JSON.parse(frame.slice(boundary+2));if(update.eventId){if(received.has(update.eventId))continue;received.add(update.eventId);if(received.size>500)received.delete(received.values().next().value);if(update.incidentId&&['COMPLETED','CANCELLED'].includes(update.type))window.dispatchEvent(new window.CustomEvent('resqnet-incident-transition',{detail:{id:update.incidentId,status:update.type}}));window.dispatchEvent(new Event('resqnet-update'));continue}setAmbulances(prev=>prev.map(a=>a.id===update.unitNumber?{...a,position:[update.latitude,update.longitude],status:update.status,heading:update.heading??a.heading,locationUpdatedAt:update.updatedAt,gpsSource:update.gpsSource,remainingDistanceMeters:update.remainingDistanceMeters,remainingEtaSeconds:update.remainingEtaSeconds}:a))}catch{}
        }
      }
      current.onclose=()=>{
        clearHeartbeat();window.clearTimeout(handshake);if(!disposed)setWsStatus('Reconnecting')
        if(!disposed){const delay=Math.min(30000,1000*2**Math.min(attempts++,5))+Math.random()*500;retryTimer=window.setTimeout(connect,delay)}
      }
      // The close event owns retries; do not abort the same socket twice on error.
      current.onerror=()=>{}
      current.resqnetCleanup=()=>{clearHeartbeat();window.clearTimeout(handshake)}
    }
    // Defer opening so React StrictMode's setup/cleanup probe cannot abort a
    // WebSocket while Vite is still forwarding its upgrade handshake.
    retryTimer=window.setTimeout(connect,0)
    return()=>{
      disposed=true;window.clearTimeout(retryTimer)
      if(!socket)return
      socket.resqnetCleanup?.()
      if(socket.readyState===WebSocket.OPEN){socket.send('DISCONNECT\n\n\0');socket.close(1000,'Portal changed')}
      else if(socket.readyState===WebSocket.CONNECTING){socket.onopen=()=>socket.close(1000,'Portal changed')}
    }
  },[city,token,role])
 return wsStatus
}
