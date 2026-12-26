import type { AirTraffic } from './festival-flight.ts'
import type { weather } from '../server/sky.ts'

type Report = NonNullable<ReturnType<typeof weather>>
type Planes = Parameters<AirTraffic['flights']>[0]
export class Observations {
  current?:Report
  flightAt=0
  private next = {weather:0,flights:0}
  private async refresh(key:'weather'|'flights',festival:AirTraffic,now:number) {
    this.next[key]=now+(key==='weather'?600000:35000)
    try {
      const r=await fetch('/api/'+key,{signal:AbortSignal.timeout(8500)})
      if(!r.ok) return
      const value=await r.json() as (Report & {planes:Planes})|null
      if(!value || !Number.isFinite(value.at)) return
      if(key==='weather') this.current=value
      else if(Array.isArray(value.planes) && Math.abs(now-value.at)<45000) {
        this.flightAt=value.at
        festival.flights(value.planes)
      }
    } catch { /* No observation available. Keep the last report until it expires. */ }
  }
  tick(festival:AirTraffic, flight:boolean) {
    const now=Date.now()
    if(now>=this.next.weather) void this.refresh('weather',festival,now)
    if(flight && now>=this.next.flights) void this.refresh('flights',festival,now)
    if(this.current && Math.abs(now-this.current.at)>5400000) this.current=undefined
    if(this.flightAt && Math.abs(now-this.flightAt)>45000) { festival.flights([]); this.flightAt=0 }
  }
}
const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jerusalem',hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
export function localHour(ms:number) {
  const [h,m]=parts.format(ms).split(':').map(Number)
  return h+m/60
}
export const lightTime = (ms:number,hour:number) => ms + (hour-localHour(ms))*3600000
