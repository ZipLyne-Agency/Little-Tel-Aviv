import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {weather,aircraft,SkyCache,interval,type Storage} from '../server/sky.ts'
import {localHour,lightTime} from '../src/observations.ts'
import {tour,scout} from '../src/flight.ts'
import {readRoutes} from '../src/shared/routes.ts'
import {Day} from '../src/replay.ts'
import type {Vehicle} from '../src/live.ts'
import {LiveFeed} from '../src/live.ts'

const now=Date.parse('2026-12-23T09:00:00Z')
test('METAR distinguishes current weather from predictions, expires old reports and converts knots',()=>{
  const o={obsTime:now/1000,rawOb:'LLBG 231000Z +TSRA BKN023',wspd:10,temp:18,cover:'BKN'}
  const observed=weather(o,now)!
  assert.equal(observed.rain,1)
  assert.equal(observed.storm,true)
  assert.ok(Math.abs(observed.wind-5.1444)<.001)
  assert.equal(weather({...o,rawOb:'LLBG 231000Z CAVOK TEMPO +TSRA'},now)!.rain,0)
  assert.equal(weather(o,now+5400001),null)
  for(const date of ['2026-07-01','2026-12-01']){
    const ms=Date.parse(date+'T08:00Z')
    assert.equal(localHour(lightTime(ms,17.5)),17.5)
  }
})
test('flight reports exclude old positions and private craft and strip raw attributes',()=>{
  const jet={flight:'ELY401 ',lat:32.07,lon:34.79,alt_baro:3200,track:90,gs:174,t:'A321',seen_pos:1}
  const data={now,ac:[jet,{...jet,flight:'PRIVATE'},{...jet,seen_pos:60},{...jet,t:'R44'}]}
  const planes=aircraft(data,now)
  assert.equal(planes.length,1)
  assert.deepEqual(Object.keys(planes[0]).sort(),['a','call','speed','x','y','z'])
  assert.equal(planes[0].x,0)
  assert.equal(aircraft(data,now+100000).length,0)
})
test('concurrent viewers, restarts and a rate limit share the upstream budget',async()=>{
  const map=new Map(),store:Storage={async get(k){return map.get(k)},async put(k,s){map.set(k,structuredClone(s))}}
  let count=0
  const fail=async()=>{count++;return new Response(null,{status:429,headers:{'retry-after':'900'}})}
  const cache=new SkyCache()
  const requests=Array.from({length:80},()=>cache.read('flights',store,fail,now))
  assert.ok((await Promise.all(requests)).every(r=>r==='null'))
  await new SkyCache().read('flights',store,fail,now+interval.flights+1)
  assert.equal(count,1)
  await new SkyCache().read('flights',store,fail,now+900001)
  assert.equal(count,2)
  const drop=async()=>{count++;throw Error('unreachable')}
  await cache.read('weather',store,drop,now)
  await new SkyCache().read('weather',store,drop,now+interval.weather-1)
  assert.equal(count,3)
})
test('the opening returns to the map without a subject, skipping faded and blocked vehicles',()=>{
  const home={x:9,z:3,d:900,p:.8,a:0}
  const v={route:{line:{length:600},rail:true},x:10,z:-200,y:-5,s:110,alpha:1,speed:10,a:.5} as Vehicle
  assert.equal(scout([{...v,alpha:0},{...v,hid:true},v],true),v)
  assert.equal(scout([v],true,()=>false),undefined)
  for(const subject of [v,undefined]){
    for(let i=0;i<=212;i++){
      const p=tour(i/10,subject,home)
      assert.ok(Object.values(p).every(Number.isFinite)&&p.d>9&&p.p<Math.PI/2)
    }
    assert.ok(Math.abs(tour(21.2,subject,home).d-home.d)<.001)
  }
})
test('each recorded hour maps to the baked network and supports backwards scrubbing',async t=>{
  const raw=readFileSync('public/data/lines.bin')
  const routes=readRoutes(JSON.parse(readFileSync('public/data/routes.json','utf8')),new Int16Array(raw.buffer,raw.byteOffset,raw.byteLength/2))
  const samples=JSON.parse(readFileSync('public/weekday.json','utf8'))
  t.mock.method(globalThis,'fetch',async()=>Response.json(samples))
  const day=new Day()
  await day.load()
  for(let hour=23;hour>=0;hour--){
    const trips=day.vehicles(routes,hour)
    assert.equal(trips.length,samples[hour].length)
    assert.ok(trips.every(v=>[v.x,v.z,v.a,v.y,v.s].every(Number.isFinite)))
  }
  assert.ok(day.vehicles(routes,9).length>day.vehicles(routes,3).length)
})
test('five-minute replay follows only the same trip and leaves a missing report blank',async t=>{
  const raw=readFileSync('public/data/lines.bin')
  const routes=readRoutes(JSON.parse(readFileSync('public/data/routes.json','utf8')),new Int16Array(raw.buffer,raw.byteOffset,raw.byteLength/2))
  const samples=JSON.parse(readFileSync('public/data/archive.json','utf8'))
  t.mock.method(globalThis,'fetch',async()=>Response.json(samples))
  const day=new Day()
  await day.load()
  assert.equal(samples.day,'2026-12-23')
  assert.equal(samples.step,5)
  let riding=0,reported=0
  for(let n=0;n<288;n++){
    const trips=day.vehicles(routes,n/12)
    assert.equal(trips.length,samples.frames[n].length,'frame '+n)
    assert.equal(day.byId.size,trips.length)
    reported+=trips.length
    const next=new Map<number,number[]>((samples.frames[n+1]??[]).map((row:number[])=>[row[2],row]))
    day.vehicles(routes,(n+.5)/12)
    for(const [i,v] of trips.entries()){
      const [route,start,id]=samples.frames[n][i],match=next.get(id)
      assert.ok(Number.isFinite(v.x)&&Number.isFinite(v.z))
      if(!match||match[0]!==route)assert.equal(v.s,start)
      else if(v.s!==start){
        assert.ok(Math.abs(v.s-(match[1]+start)/2)<.001)
        if(v.route.agency===2)riding++
      }
    }
  }
  assert.ok(riding>0&&reported>300000)
  assert.ok(day.vehicles(routes,17+55/60).length)
  assert.equal(day.vehicles(routes,17+50/60).length,0)
  assert.equal(day.byId.size,0)
  assert.ok(day.vehicles(routes,17.75).every(v=>v.speed===0))
})
test('pause stops polling, including tab visibility changes, and resumes once',async t=>{
  let wake=()=>{},calls=0
  Object.assign(globalThis,{document:{hidden:false,addEventListener:(_:string,f:()=>void)=>{wake=f}},window:{setTimeout:()=>0}})
  t.after(()=>{Reflect.deleteProperty(globalThis,'window');Reflect.deleteProperty(globalThis,'document')})
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(null,{status:503})})
  const feed=new LiveFeed(new Map(),()=>{})
  feed.start();await new Promise(resolve=>setImmediate(resolve))
  feed.hold(true);wake();wake();await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls,1)
  feed.hold(false);wake();wake();await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls,2)
})
