/** An optional one-day exhibit, sampled hourly. No downloads by visitors from the archive. */
import {readFileSync,writeFileSync} from 'node:fs'
import {brotliDecompressSync} from 'node:zlib'
import {minutePath,readVisits,Tracker} from '../server/feed.ts'
import {readRoutes} from '../src/shared/routes.ts'
const routes=readRoutes(JSON.parse(readFileSync('public/data/routes.json','utf8')),new Int16Array(new Uint8Array(readFileSync('public/data/lines.bin')).buffer))
const day:number[][][]=[]
for(let h=0;h<24;h++) {
  const at=Date.parse('2026-12-23T00:00:00+02:00')+3600000*h
  const r=await fetch('https://open-bus-siri-requester.hasadna.org.il/'+minutePath(at),{signal:AbortSignal.timeout(12000)})
  if(!r.ok)throw Error('Missing sample '+h+' '+r.status)
  const data=JSON.parse(brotliDecompressSync(Buffer.from(await r.arrayBuffer()),{maxOutputLength:64<<20}).toString())
  const tracker=new Tracker(routes)
  tracker.add(readVisits(data,routes))
  const sample=tracker.live(at+60000,at,at+60000).vehicles.map(row=>[Number(row[1]),Number(row.at(-1))])
  console.log(h,sample.length)
  day.push(sample)
  await new Promise(resolve=>setTimeout(resolve,1200))
}
writeFileSync('public/weekday.json',JSON.stringify(day))
