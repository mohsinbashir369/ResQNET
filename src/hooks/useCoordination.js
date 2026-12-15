import {useState, useEffect, useCallback, useRef} from 'react'
import {apiRequest} from '../services/api'
export function useCoordination(city,token){
 const [data,setData]=useState({incidents:[],capacity:[],metrics:{},notifications:[],scope:null,measurements:null,error:''})
 const generation=useRef(0)
 const refresh=useCallback(()=>window.dispatchEvent(new Event('resqnet-update')),[])
 useEffect(()=>{
  const version=++generation.current;let active=true,busy=false,scope=null,lastMeasurements=0
  setData({incidents:[],capacity:[],metrics:{},notifications:[],scope:null,measurements:null,error:''})
  if(!token)return()=>{active=false}
  const poll=async()=>{
   if(busy)return;busy=true
   try{
    scope=scope||await apiRequest('/api/me/resources')
    const [overview,notifications]=await Promise.all([apiRequest(`/api/zones/${encodeURIComponent(city)}/coordination`),apiRequest('/api/notifications')])
    let measurements
    if(['DISPATCHER','SYSTEM_ADMIN'].includes(scope.role)&&Date.now()-lastMeasurements>15000){measurements=await apiRequest('/api/system/measurements').catch(()=>({database:'Unavailable',redis:'Unavailable',kafka:'Unavailable'}));lastMeasurements=Date.now()}
    if(active&&version===generation.current)setData(previous=>({...previous,...overview,notifications,scope,measurements:measurements||previous.measurements,error:''}))
   }catch(error){if(active)setData(previous=>({...previous,error:error.message}))}finally{busy=false}
  }
  poll();const timer=setInterval(poll,3000);window.addEventListener('resqnet-update',poll)
  return()=>{active=false;clearInterval(timer);window.removeEventListener('resqnet-update',poll)}
 },[city,token])
 return {...data,refresh}
}
