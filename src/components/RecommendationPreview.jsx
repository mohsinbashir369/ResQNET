import {useEffect, useState} from 'react'
import {apiRequest} from '../services/api'
export default function RecommendationPreview({report}){
 const [data,setData]=useState(null),[error,setError]=useState('')
 useEffect(()=>{let active=true;setData(null);setError('');apiRequest(`/api/reports/${report.id}/recommendations`).then(value=>{if(active)setData(value)}).catch(error=>{if(active)setError(error.message)});return()=>{active=false}},[report.id])
 return <div className="mt-3 rounded-lg border border-white/10 p-3 text-xs text-slate-400">{error||(!data?'Loading eligible receiving hospitals...':data.hospitals.length?`${data.requirement}. Recommended ${data.hospitals[0].name}; ${data.hospitals[0].method}: ${Number(data.hospitals[0].rankValue).toFixed(1)}. Availability is checked again when you confirm.`:'No eligible hospital currently available; the report will remain pending.')}</div>
}
