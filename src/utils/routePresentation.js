const hidden=new Set(['COMPLETED','CANCELLED','HANDOVER_COMPLETED','REASSIGNMENT_REQUIRED','REJECTED'])
export function routeLegState(status,leg,fresh=true){
 if(hidden.has(status))return 'hidden'
 if(leg==='outbound'){
  if(['ARRIVED_AT_SCENE','TRANSPORTING','ARRIVED_AT_HOSPITAL'].includes(status))return 'completed'
  return status==='EN_ROUTE'&&fresh?'active':'planned'
 }
 if(status==='ARRIVED_AT_HOSPITAL')return 'completed'
 return status==='TRANSPORTING'&&fresh?'active':'planned'
}
