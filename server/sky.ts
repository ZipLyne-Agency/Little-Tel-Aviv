import { toX, toZ } from '../src/shared/geo.ts'

export const interval = { weather: 600_000, flights: 30_000 }
export type Source = keyof typeof interval
const urls = {
  weather: 'https://aviationweather.gov/api/data/metar?ids=LLBG&format=json',
  flights: 'https://api.adsb.lol/v2/lat/32.07/lon/34.79/dist/12'
}
export function weather(o: {obsTime:number; rawOb:string; cover:string; wspd:number; temp:number}, now:number) {
  if (!o || typeof o.rawOb!=='string' || !Number.isFinite(o.obsTime) || Math.abs(now - o.obsTime*1000)>5400000 || !Number.isFinite(o.temp)) return null
  const report = o.rawOb.split(/\b(?:TEMPO|BECMG|PROB\d+|RMK)\b/)[0]
  const wet = report.match(/\s([+-]?)(?:SH|TS|FZ)?(?:RA|DZ)/)
  const storm = /\s[+-]?TS/.test(report)
  return { at:o.obsTime*1000, temp:o.temp, wind:Math.min(40,Math.max(0,o.wspd * .51444 || 0)), storm,
    haze:/\b(?:HZ|BR|FG|DU|SA)\b/.test(report)?1:0,
    rain:wet ? wet[1]==='+' ? 1 : wet[1]==='-' ? .34 : .72 : 0,
    cloud:({FEW:.2,SCT:.45,BKN:.78,OVC:1} as Record<string,number>)[o.cover] ?? (wet ? .8 : .04) }
}

interface Aircraft { flight:string; lat:number; lon:number; track:number; gs:number; alt_baro:number; seen_pos:number; t:string }
/** Only airliner types and scheduled-carrier call signs. Never return registrations or receiver data. */
export function aircraft(report:{now:number;ac:Aircraft[]},now:number) {
  if (!report || !Array.isArray(report.ac) || !Number.isFinite(report.now) || Math.abs(now-report.now)>90000) return []
  return report.ac.filter(p=>/^(?:ELY|ISR|AIZ|DLH|UAL|DAL|BAW|AFR|AEE|WZZ|WMT|UAE|FDB|LOT|ETD|ITY|AUA|SWR|RYR|KLM|THY)\d{1,4}[A-Z]?$/.test(p.flight?.trim())
    && /^(?:A[23]|B7|E1|E2|AT[47])/.test(p.t)
    && [p.lat,p.lon,p.track,p.gs,p.alt_baro,p.seen_pos].every(Number.isFinite)
    && p.alt_baro>180 && p.alt_baro<18000 && p.gs>35 && p.gs<580 && p.seen_pos<25)
    .slice(0,10).map(p=>({call:p.flight.trim(), x:toX(p.lon),z:toZ(p.lat), y:p.alt_baro*.3048-35, a:(p.track-90)*Math.PI/180, speed:p.gs*.51444}))
}

type Sample = { until:number; body:string }
export interface Storage { get(k:string):Promise<Sample|undefined>; put(k:string,v:Sample):Promise<unknown> }
/** One shared reservation per source across all visitors, including failures and restarts. */
export class SkyCache {
  private pending = new Map<Source,Promise<string>>()
  private latest = new Map<Source,Sample>()
  read(key:Source, store?:Storage, request=fetch, now=Date.now()):Promise<string> {
    const p = this.pending.get(key)
    if (p) return p
    const task = this.load(key,store,request,now).finally(()=>this.pending.delete(key))
    this.pending.set(key,task)
    return task
  }
  private async load(key:Source, store:Storage|undefined, request:typeof fetch, now:number) {
    const previous = this.latest.get(key) ?? await store?.get(key)
    if (previous && previous.until>now) { this.latest.set(key,previous); return previous.body }
    const sample = {until:now+interval[key],body:'null'}
    await store?.put(key,sample)
    this.latest.set(key,sample)
    try {
      const r = await request(urls[key],{signal:AbortSignal.timeout(6000),redirect:'error',headers:{'User-Agent':'LittleTelAviv/1.0 https://littletlv.ziplyne.agency'}})
      if (r.status===429) {
        sample.until=now+Math.max(interval[key],Math.min(86400,Number(r.headers.get('retry-after')) || 86400)*1000)
        await store?.put(key,sample)
      }
      if (!r.ok) return 'null'
      const data = await r.json() as Parameters<typeof weather>[0][] & Parameters<typeof aircraft>[0]
      sample.body=JSON.stringify(key==='weather'?weather(data[0],now):{at:data.now, planes:aircraft(data,now)})
      await store?.put(key,sample)
    } catch { /* An unavailable observation must never block the map. */ }
    return sample.body
  }
}
