export const LIVE_GPS_WINDOW_MS=20000
export function isGpsFresh(unit,now=Date.now()){const time=Date.parse(unit?.locationUpdatedAt);return Number.isFinite(time)&&now>=time&&now-time<LIVE_GPS_WINDOW_MS}
export function coordinates(lat,lon){if(String(lat).trim()===''||String(lon).trim()==='')return null;const a=Number(lat),b=Number(lon);return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180?[a,b]:null}
const rad=value=>value*Math.PI/180
export function distanceKm(a,b){const dLat=rad(b[0]-a[0]),dLon=rad(b[1]-a[1]);const q=Math.sin(dLat/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLon/2)**2;return 6371*2*Math.atan2(Math.sqrt(q),Math.sqrt(Math.max(0,1-q)))}
export function durationLabel(seconds){if(!Number.isFinite(seconds)||seconds<0)return 'Not available';const n=Math.ceil(seconds);return `${Math.floor(n/60)} min ${String(n%60).padStart(2,'0')} sec`}
// Preserve every intervening road vertex when animating between telemetry fixes.
export function roadSectionBetween(points,start,end){
 const project=p=>{let best={distance:Infinity,offset:0};for(let i=0;i<points.length-1;i++){const a=points[i],b=points[i+1],dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;const t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;const distance=Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);if(distance<best.distance)best={distance,offset:i+t}}return best.offset}
 const a=project(start),b=project(end)
 return [start,...(b>=a?points.slice(Math.floor(a)+1,Math.ceil(b)):[]),end]
}
