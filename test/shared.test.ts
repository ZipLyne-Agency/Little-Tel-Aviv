import test from 'node:test'
import assert from 'node:assert/strict'
import { along, Line } from '../src/shared/geo.ts'
import { Crossings } from '../src/crossings.ts'
import { LiveFeed } from '../src/live.ts'
import { prediction } from '../src/prediction.ts'
import { scheduleAt, type Route } from '../src/shared/routes.ts'
import { Feed, minutePath, readVisits, Tracker } from '../server/feed.ts'
import { LAT0, LON0, KX, KZ } from '../src/shared/geo.ts'

const straight = new Line(new Float32Array([0, 0, 1000, 0, 3000, 0]))
const route = (line: Line, extra: Partial<Route> = {}): Route => ({ id: 7, rail: false, short: '7', agency: 5, dest: ['א', 'A'], line, stops: [{ stop: 0, s: 0, t: 0 }, { stop: 1, s: 1000, t: 100 }, { stop: 2, s: 3000, t: 500 }], clip: 0, under: [], pass: [], ...extra })
const visit = (x: number, z: number, t: number, over = {}) => ({ id: '5-1', route: 7, t, x, z, from: 0, departs: 0, ...over })

test('live positions use the current clock, taper to rest, and cannot invent motion', () => {
  const r=route(straight)
  const feed=new LiveFeed(new Map([[7,r]]),()=>{})
  feed.now=()=>1020
  assert.equal(feed.shownAt(),1020)
  const moving=prediction(r,[940,100,1000,700],1)
  assert.equal(moving.at(feed.shownAt()),900)
  assert.ok(prediction(r,[940,100,1000,700],2).at(1020)<900)
  assert.equal(moving.at(1090),moving.at(1180))
  assert.equal(prediction(r,[1000,700],1).at(1070),700)
  assert.equal(prediction(r,[940,700,1000,700],1).at(1070),700)
  assert.equal(prediction(r,[810,100,1000,700],1).at(1070),700)
  const train=route(straight,{rail:true,agency:2})
  assert.equal(prediction(train,[940,100,1000,700],1).at(1080),1000)
  assert.equal(prediction(train,[940,100,1000,1000],1).at(1080),1000)
})

test('a prediction never changes a measured arrival, and a corrected position fades before relocating',()=>{
  const r=route(straight), f=new LiveFeed(new Map([[7,r]]),()=>{})
  let now=1060
  f.now=()=>now
  const v={id:'bus',route:r,fixes:[940,100,1000,700],s:NaN,speed:0,alpha:0,seen:0,x:0,y:0,z:0,a:0,lag:0,hit:false,hid:false,moved:0,out:false,side:0,body:[]}
  f.vehicles.set(v.id,v)
  for(let i=0;i<40;i++)f.step(1/30,false)
  assert.equal(v.s,1300)
  assert.equal(f.arrival(v,1000),1030)
  v.fixes=[1000,700,1060,700]
  f.step(1/30,false)
  assert.equal(v.s,1300)
  assert.ok(v.alpha>0&&v.alpha<1)
  for(let i=0;i<40;i++)f.step(1/30,false)
  assert.equal(v.s,700)
  assert.equal(v.alpha,1)
  now=1181
  assert.ok(f.stale(v))
})

test('a future timestamp cannot displace a valid position on a cold start', async()=>{
  const r=route(straight)
  const feed=new Feed(new Map([[7,r]]),async ms=>({out:ms+20000,visits:[
    visit(100,0,ms/1000),visit(900,0,ms/1000+800)
  ]}))
  try {
    const data=await feed.get()
    assert.equal(data.vehicles.length,1)
    assert.equal(data.vehicles[0].at(-1),100)
    assert.equal(Number(data.vehicles[0].at(-2))+data.base,data.snapshot/1000)
  } finally {feed.stop()}
})

test('a vehicle passes through every report and never backs up', () => {
  const f = [0, 100, 60, 700, 120, 700, 180, 1400]
  for (let i = 0; i < f.length; i += 2) assert.ok(Math.abs(along(f, f[i]) - f[i + 1]) < 1e-6)
  let last = -1
  for (let t = -20; t < 300; t += 0.5) { const s = along(f, t); assert.ok(s >= last - 1e-6, `backs up at ${t}`); last = s }
  assert.ok(last < 1400 + 45 * 12, 'coasting is bounded')
})
test('a street used twice is matched to the right pass', () => {
  const back = new Line(new Float32Array([0, 0, 2000, 0, 2000, 10, 0, 10]))
  assert.ok(Math.abs(back.match(500, 5, 450).s - 500) < 2)
  assert.ok(Math.abs(back.match(500, 5, 3400).s - 3510) < 2)
})
test('tracker keeps order, drops vehicles off their line, restarts on a new trip', () => {
  const k = new Tracker(new Map([[7, route(straight)]]))
  k.add([visit(100, 3, 1000)]); k.add([visit(600, 3, 1060)]); k.add([visit(600, 3, 1060)]); k.add([visit(580, 3, 1120)])
  assert.deepEqual(k.tracks.get('5-1')!.fixes, [1000, 100, 1060, 600, 1120, 600])
  k.add([visit(20, 0, 1180)])
  assert.deepEqual(k.tracks.get('5-1')!.fixes, [1180, 20])
  k.add([visit(900, 400, 1240)]); k.add([visit(900, 400, 1300)]); k.add([visit(200, 0, 1360)])
  assert.deepEqual(k.tracks.get('5-1')!.fixes, [1180, 20, 1360, 200], 'a stray reading is ignored')
  for (const t of [1420, 1480, 1540]) k.add([visit(900, 400, t)])
  assert.equal(k.tracks.size, 0)
  k.add([visit(0, 0, 1300, { departs: 2000 })])
  assert.equal(k.tracks.size, 0)
})
test('stale vehicles are not served', () => {
  const k = new Tracker(new Map([[7, route(straight)]]))
  k.add([visit(100, 3, 1000)])
  assert.equal(k.live(1_060_000, 0, 0).vehicles.length, 1)
  assert.equal(k.live(1_400_000, 0, 0).vehicles.length, 0)
})
test('snapshot parsing skips unknown lines and places outside the map', () => {
  const v = (LineRef: string, lon: number) => ({ RecordedAtTime: '2026-12-23T10:00:00+02:00', MonitoredVehicleJourney: { LineRef, OperatorRef: '5', VehicleRef: '9', OriginAimedDepartureTime: '2026-12-23T09:30:00+02:00', VehicleLocation: { Longitude: String(lon), Latitude: String(LAT0) }, MonitoredCall: { DistanceFromStop: '40' } } })
  const got = readVisits({ Siri: { ServiceDelivery: { StopMonitoringDelivery: [{ MonitoredStopVisit: [v('7', LON0 + 100 / KX), v('8', LON0), v('7', 35.5)] }] } } }, new Map([[7, route(straight)]]))
  assert.equal(got.length, 1)
  assert.ok(Math.abs(got[0].x - 100) < 0.01 && KZ > 0)
  assert.equal(got[0].t, Date.UTC(2026, 11, 23, 8) / 1000)
})
test('pace learns how slowly a line really runs', () => {
  const k = new Tracker(new Map([[7, route(straight)]]))
  assert.equal(k.pace(k.routes.get(7)!), 1)
  // The timetable allows 100 s for the first kilometre; these buses take 200 s.
  k.add(Array.from({ length: 360 }, (_, n) => visit((n % 9 + 1) * 100, 0, 1020 + n % 9 * 20, { id: `5-${Math.floor(n / 9)}` })))
  assert.ok(Math.abs(k.pace(k.routes.get(7)!) - 2) < 0.05)
  assert.ok(Math.abs(k.live(1_200_000, 0, 0).pace[7] - 2) < 0.05)
})
test('names and times', () => {
  assert.equal(minutePath(Date.UTC(2026, 11, 23, 8, 5)), '2026/12/23/08/05.br')
  assert.equal(scheduleAt(route(straight), 2000), 300)
})
test('an outage answers at once from the last data and backs off', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 11, 23, 9, 0, 57) })
  let calls = 0, up = true
  const feed = new Feed(new Map([[7, route(straight)]]), async () => { calls++; if (!up) throw new Error('down'); return { visits: [visit(100, 0, Date.now() / 1000 - 40)], out: Date.now() } })
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
  assert.equal((await feed.get()).vehicles.length, 1)
  up = false; calls = 0
  for (let s = 0; s < 600; s++) { t.mock.timers.tick(1000); await flush(); if (s % 5 === 0) await feed.get() }
  assert.ok(calls <= 12, `${calls} requests in ten minutes of outage`)
  up = true
  for (let s = 0; s < 125; s++) { t.mock.timers.tick(1000); await flush(); await feed.get() }
  assert.ok(Date.now() - feed.snapshot < 200_000, 'recovers')
  feed.stop()
})

/** A source that publishes each minute's snapshot `after` seconds into it, watched for a while. */
async function source(t: any, after: (minute: number) => number, seconds: number, each: (feed: Feed, second: number, ask: () => Promise<any>) => Promise<void>) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 11, 23, 9, 0, 57) })
  const count = { calls: 0 }, feed = new Feed(new Map([[7, route(straight)]]), async m => { count.calls++; if (Date.now() < m + after(m / 60000) * 1000) throw new Error('404'); return { visits: [visit((m / 1000) % 3000 / 2, 0, m / 1000)], out: m + after(m / 60000) * 1000 } })
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }
  for (let s = 0; s < seconds; s++) { t.mock.timers.tick(1000); await flush(); await each(feed, s, () => feed.get()) }
  feed.stop(); return count.calls
}
test('each snapshot is fetched soon after it comes out, whenever in the minute that is', async t => {
  // It drifts a second later every minute and now and then starts over, as the real one does; starting over may cost one minute.
  let late = 0; const after = (m: number) => 25 + (m % 40)
  const calls = await source(t, after, 1800, async (feed, s, ask) => { await ask(); if (s > 300) for (let m = Math.floor(Date.now() / 60000) * 60000; ; m -= 60000) { const out = m + after(m / 60000) * 1000; if (out > Date.now()) continue; if (feed.snapshot < m && m / 60000 % 40) late = Math.max(late, Date.now() - out); break } })
  assert.ok(late <= 8_000, `${late} ms late`); assert.ok(calls <= 30 * 4, `${calls} requests in half an hour`)
})
test('coming back after a sleep never gets old data', async t => {
  let slept = 0
  await source(t, () => 40, 2400, async (_, s, ask) => { if (s < 120) await ask(); if (s >= 1200 && s % 97 === 0) { const d = await ask(); slept = Math.max(slept, Date.now() - d.snapshot) } })
  assert.ok(slept < 120_000, `${slept} ms old`)
})

test('slow redraws keep active reports visible and retire expired reports', () => {
  const r=route(new Line(new Float32Array([0,0,1000,0])),{id:1,rail:true})
  const feed=new LiveFeed(new Map([[1,r]]),()=>{})
  let now=0
  feed.shownAt=()=>now
  const v={id:'rail',route:r,fixes:[0,100,60,700],s:NaN,speed:0,alpha:0,seen:0,x:0,y:0,z:0,a:0,lag:0,hit:false,hid:false,moved:0,side:0,out:false,body:[]}
  feed.vehicles.set(v.id,v)
  for(;now<=60;now+=4)feed.step(.1,true)
  assert.equal(v.s,700)
  assert.equal(v.alpha,1)
  now=231
  feed.step(.1,true)
  assert.equal(feed.vehicles.size,0)
})

/** A tram line along x and a bus line across it at x = 500, both with one vehicle. */
function junction(bus: number[], tram: number[]) {
  const rail = route(new Line(new Float32Array([0, 0, 1000, 0])), { id: 1, rail: true }), road = route(new Line(new Float32Array([500, -500, 500, 500])), { id: 2 })
  const feed = new LiveFeed(new Map([[1, rail], [2, road]]), () => {}); let now = 0; feed.shownAt = () => now
  const add = (id: string, r: Route, fixes: number[]) => { const v = { id, route: r, fixes, s: NaN, speed: 0, alpha: 0, seen: 0, x: 0, y: 0, z: 0, a: 0, lag: 0, hit: false, hid: false, moved: 0, side: 0, out: false, body: [] }; feed.vehicles.set(id, v); return v }
  const b = add('b', road, bus), t = add('t', rail, tram); let met = 0, held = 0
  for (; now < 170; now += 1 / 30) {
    feed.step(1 / 30, false)
    const front = t.s - t.lag, at = b.s - b.lag
    if (b.alpha && t.alpha && Math.abs(at - 500) < 8 && front > 498.7 && front - 72 < 501.3) met++
    held = Math.max(held, b.lag)
  }
  return { met, held, bus: b.s - b.lag }
}
test('a bus line and a tram line that cross are found once, where they cross', () => {
  const rail = route(new Line(new Float32Array([0, 0, 1000, 0])), { id: 1, rail: true }), x = new Crossings([rail]).of(route(new Line(new Float32Array([500, -500, 500, 500])), { id: 2 }))
  assert.equal(x.length, 1); assert.ok(Math.abs(x[0].from - 498) < 2 && Math.abs(x[0].to - 502) < 2)
})
test('a bus waits at the tracks for a train and then drives on', () => {
  const r = junction([0, 380, 60, 620, 120, 800, 180, 900], [0, 200, 60, 800, 120, 990]); assert.equal(r.met, 0); assert.ok(r.held > 5); assert.ok(r.bus > 800)
})
test('a bus reported standing on the tracks waits before them instead', () => {
  const r = junction([0, 380, 40, 500, 120, 502, 180, 760], [0, 0, 60, 300, 120, 900]); assert.equal(r.met, 0); assert.ok(r.bus > 600)
})
test('a bus does not wait when no train is near', () => assert.ok(junction([0, 380, 60, 620, 120, 800, 180, 900], [0, 700, 60, 800, 120, 990]).held < 1))
