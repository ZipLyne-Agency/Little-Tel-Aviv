/** One untimed ID per journey, never a license plate or stable vehicle ID in the archive. */
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {brotliDecompressSync} from 'node:zlib'
import {minutePath,readVisits,Tracker} from '../server/feed.ts'
import {readRoutes} from '../src/shared/routes.ts'
import {setTimeout as pause} from 'node:timers/promises'

const routes=readRoutes(JSON.parse(readFileSync('public/data/routes.json','utf8')),new Int16Array(new Uint8Array(readFileSync('public/data/lines.bin')).buffer))
const cache=homedir()+'/Library/Caches/tlv-live/replay/'
mkdirSync(cache,{recursive:true,mode:0o700})
const day='2026-12-23', start=Date.parse(day+'T00:00:00+02:00')
const frames:number[][][]=[],step=5
let last=new Map<string,number>(),seq=0
for(let minute=0;minute<1440;minute+=step){
  const ms=start+minute*60000,path=cache+day+'-'+minute+'.br'
  if(!existsSync(path)&&!process.argv.includes('--offline')){
    await pause(1100)
    const r=await fetch('https://open-bus-siri-requester.hasadna.org.il/'+minutePath(ms),{signal:AbortSignal.timeout(20000),redirect:'error'})
    if(r.ok){
      const data=Buffer.from(await r.arrayBuffer())
      if(data.length>8<<20)throw Error('Archive too large')
      brotliDecompressSync(data,{maxOutputLength:64<<20})
      writeFileSync(path,data,{mode:0o600})
    }else if(r.status!==404)throw Error('Archive '+minute+' status '+r.status)
  }
  if(!existsSync(path)){
    // A missing cache entry is only expected for the confirmed 17:50 gap.
    if(process.argv.includes('--offline')&&minute!==17*60+50)throw Error('Missing cached source '+minute)
    console.log('No observation at',minute);frames.push([]);last.clear();continue
  }
  const data=JSON.parse(brotliDecompressSync(readFileSync(path),{maxOutputLength:64<<20}).toString())
  const visits=readVisits(data,routes), tracker=new Tracker(routes)
  const departures=new Map(visits.map(v=>[v.id,v.departs]))
  tracker.add(visits)
  const frame:number[][]=[], current=new Map<string,number>()
  for(const [id,route,,s] of tracker.live(ms+60000,ms,ms+60000).vehicles){
    const departure=departures.get(String(id))
    const key=[id,route,departure].join('/')
    const n=Number.isFinite(departure)?last.get(key)??++seq:++seq
    current.set(key,n)
    frame.push([Number(route),Number(s),n])
  }
  last=current;frames.push(frame)
  if(minute%30===0)console.log(minute,frame.length)
}
if(frames.filter(f=>f.length===0).length>12)throw Error('Incomplete archive')
const target='public/data/archive.json', output=JSON.stringify({day,step,frames})
if(process.argv.includes('--check')){
  if(readFileSync(target,'utf8')!==output)throw Error('Archive does not match source observations')
  console.log('Verified all intervals against source observations')
}else writeFileSync(target,output)
