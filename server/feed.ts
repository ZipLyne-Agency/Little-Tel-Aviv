import { brotliDecompress } from 'node:zlib'
import { promisify } from 'node:util'
import { inFrame, toX, toZ } from '../src/shared/geo.ts'
import { isHeavyRail, scheduleAt, type Live, type Route } from '../src/shared/routes.ts'

const unbrotli = promisify(brotliDecompress)
const HOST = 'https://open-bus-siri-requester.hasadna.org.il/'
/** The snapshot named for a minute comes out 9 to 73 seconds into it, drifting slowly through the day. */
const LATEST = 80_000, AGAIN = 6_000
const MINUTE = 60_000, IDLE = 15 * MINUTE, KEEP = 4, MAX_AGE = 5 * 60, OFF_LINE = 45

export interface Visit { id: string; route: number; t: number; x: number; z: number; from: number; departs: number }
interface Track { route: number; fixes: number[]; strays: number; departs: number }

export const minutePath = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace(/[-T:]/g, '/') + '.br'

/** Pulls the visits inside the map out of one ministry snapshot. */
export function readVisits(json: any, routes: Map<number, Route>): Visit[] {
  const out: Visit[] = []
  for (const d of json?.Siri?.ServiceDelivery?.StopMonitoringDelivery ?? []) for (const v of d.MonitoredStopVisit ?? []) {
    const j = v.MonitoredVehicleJourney, route = Number(j?.LineRef)
    if (!j?.VehicleLocation || !j.VehicleRef || !routes.has(route)) continue
    const x = toX(Number(j.VehicleLocation.Longitude)), z = toZ(Number(j.VehicleLocation.Latitude))
    const t = Date.parse(v.RecordedAtTime) / 1000
    if (!inFrame(x, z) || !Number.isFinite(t)) continue
    out.push({ id: `${j.OperatorRef}-${j.VehicleRef}`, route, t, x, z, from: Number(j.MonitoredCall?.DistanceFromStop), departs: Date.parse(j.OriginAimedDepartureTime) / 1000 })
  }
  return out
}

const paceGroup = (r: Route) => isHeavyRail(r) ? 2 : Number(r.rail)

/** Turns raw positions into distance along each vehicle's route, and remembers the last few reports. */
export class Tracker {
  readonly tracks = new Map<string, Track>()
  readonly routes: Map<number, Route>
  /** Real and timetabled seconds spent on the road lately: per route, and for trains [2], trams [1] and buses [0]. */
  private readonly spent = new Map<number, [real: number, planned: number]>()
  private readonly all: [number, number][] = [[0, 0], [0, 0], [0, 0]]
  constructor(routes: Map<number, Route>) { this.routes = routes }

  private learn(r: Route, from: number, to: number, seconds: number) {
    // Waiting at either end of the route says nothing about traffic.
    if (from < r.stops[0].s + 60 || to > r.stops.at(-1)!.s - 100) return
    const planned = scheduleAt(r, to) - scheduleAt(r, from), own = this.spent.get(r.id) ?? [0, 0]
    this.spent.set(r.id, own)
    for (const k of [own, this.all[paceGroup(r)]]) { k[0] += seconds; k[1] += planned }
  }
  /** The published timetable gives one running time for the whole day, so the real pace comes from the road. */
  pace(r: Route) {
    const [real, planned] = this.all[paceGroup(r)], usual = planned > 300 ? real / planned : 1, own = this.spent.get(r.id) ?? [0, 0]
    return Math.min(3, Math.max(0.6, (own[0] + usual * 900) / (own[1] + 900)))
  }

  add(visits: Visit[]) {
    for (const k of [...this.spent.values(), ...this.all]) { k[0] *= 0.94; k[1] *= 0.94 }
    for (const v of visits.sort((a, b) => a.t - b.t)) {
      const r = this.routes.get(v.route)!
      let k = this.tracks.get(v.id)
      if (k && v.t <= k.fixes[k.fixes.length - 2]) continue
      // Waiting at the first stop for a trip that starts later: not on the road yet.
      if (v.departs - v.t > 120) { this.tracks.delete(v.id); continue }
      if (k && (k.route !== v.route || (Number.isFinite(k.departs) && Number.isFinite(v.departs) && k.departs !== v.departs))) k = undefined
      const f = k?.fixes, lastT = f ? f[f.length - 2] : 0, lastS = f ? f[f.length - 1] : 0
      // The Red Line's own distance field is unreliable; its line never crosses itself, so it needs no hint.
      const hint = f ? lastS + Math.min(900, (v.t - lastT) * 6) : !r.rail && v.from > 0 ? v.from - r.clip : undefined
      const m = r.line.match(v.x, v.z, hint)
      // One stray position is usually a bad reading. Three in a row is a vehicle that left its route.
      // The reported train may be on a parallel platform track or at a station entrance.
      const heavy = isHeavyRail(r)
      if (m.off > (heavy ? 100 : OFF_LINE)) { if (k && ++k.strays >= 3) this.tracks.delete(v.id); continue }
      const s = Math.round(m.s)
      const back = lastS - s, speed = (s - lastS) / (v.t - lastT)
      if (!f || back > 150 || speed > (heavy ? 55 : 40) || v.t - lastT > MAX_AGE) this.tracks.set(v.id, { route: v.route, fixes: [v.t, s], strays: 0, departs: v.departs })
      else {
        if (Number.isFinite(v.departs)) k!.departs = v.departs
        k!.strays = 0
        this.learn(r, lastS, Math.max(lastS, s), v.t - lastT)
        f.push(v.t, Math.max(lastS, s))
        if (f.length > KEEP * 2) f.splice(0, 2)
      }
    }
  }

  live(now: number, snapshot: number, next: number): Live {
    const base = Math.floor(now / 1000) - 900, pace: Live['pace'] = {}, departures: Record<string, number> = {}, vehicles: Live['vehicles'] = []
    for (const [id, k] of this.tracks) {
      const f = k.fixes, n = f.length
      if (now / 1000 - f[n - 2] > MAX_AGE) { this.tracks.delete(id); continue }
      const end = this.routes.get(k.route)!.line.length - 40
      if (n > 2 && f[n - 1] > end && f[n - 3] > end) continue
      pace[k.route] ??= Math.round(this.pace(this.routes.get(k.route)!) * 100) / 100
      if (Number.isFinite(k.departs)) departures[id] = k.departs
      vehicles.push([id, k.route, ...f.map((q, i) => (i % 2 ? q : Math.round(q - base)))])
    }
    return { pace, departures, now, base, snapshot, next, vehicles }
  }
}

/** One snapshot, and when it came out, unix ms. */
export interface Snapshot { visits: Visit[]; out: number }

/**
 * One snapshot a minute however many people are watching, fetched as soon as it is out, and none when nobody is.
 * Callers get the last known data at once, except right after a sleep or while newer data is seconds away.
 * During an outage the retries spread out to one every two minutes.
 */
export class Feed {
  readonly tracker: Tracker
  snapshot = 0
  /** How far into its minute the last snapshot came out. */
  private lag = 40_000
  private asked = 0
  private failures = 0
  private due = 0
  private timer: NodeJS.Timeout | undefined
  private round: Promise<void> | undefined
  private readonly load: (ms: number) => Promise<Snapshot>
  constructor(routes: Map<number, Route>, load?: (ms: number) => Promise<Snapshot>) {
    this.tracker = new Tracker(routes)
    this.load = load ?? (ms => download(ms, routes))
  }

  async get(): Promise<Live> {
    this.asked = Date.now()
    if (!this.timer && !this.round) this.run()
    if (this.round && !this.failures) {
      let limit: NodeJS.Timeout | undefined
      await Promise.race([this.round, new Promise(r => { limit = setTimeout(r, 10_000) })])
      clearTimeout(limit)
    }
    return this.tracker.live(Date.now(), this.snapshot, Math.max(this.due, Date.now()) + 500)
  }
  stop() { clearTimeout(this.timer); this.timer = undefined }

  /** The first try for a minute, a little before it is expected. */
  private from(minute: number) { return minute + Math.max(8000, this.lag - 2000) }
  private newest() { return Math.floor((Date.now() - this.from(0)) / MINUTE) * MINUTE }

  private run() {
    this.timer = undefined
    const want = this.newest()
    this.round = this.catchUp(want).then(() => { this.failures = 0; this.due = Math.max(Date.now() + 1000, this.from(want + MINUTE)) }, e => {
      // Not out yet: ask again shortly. Still nothing when it should long have been there: the source has a gap or is down.
      if (Date.now() + AGAIN < want + LATEST && !this.failures) { this.due = Date.now() + AGAIN; return }
      if (++this.failures === 3) console.warn('live feed down', String(e))
      this.due = Date.now() + Math.min(120_000, 15_000 * 2 ** this.failures)
    }).then(() => {
      this.round = undefined
      if (Date.now() - this.asked > IDLE) { this.failures = 0; return }
      this.timer = setTimeout(() => this.run(), this.due - Date.now())
    })
  }

  /** The newest minute first; the few before it only once that one has answered, or when nothing recent is held. */
  private async catchUp(want: number) {
    if (this.snapshot >= want) return
    let newest = want, late: unknown, latest: Snapshot | undefined
    // The source skips minutes now and then: whoever opens the map after a quiet spell gets the last one there is.
    const oldest = this.failures ? want : Math.max(want - 3 * MINUTE, this.snapshot + MINUTE)
    for (let m = want; m >= oldest && !latest; m -= MINUTE) latest = await this.load(newest = m).catch(e => { late ??= e; return undefined })
    if (!latest) throw late
    this.lag = Math.min(75_000, latest.out - newest)
    const missed: number[] = []
    for (let m = Math.max(newest - 3 * MINUTE, this.snapshot + MINUTE); m < newest; m += MINUTE) missed.push(m)
    // Future timestamps can otherwise suppress subsequent real reports for the same vehicle.
    const accept = (sample: Snapshot) => sample.visits.filter(v => v.t * 1000 <= Math.min(Date.now(), sample.out + 999))
    for (const v of await Promise.all(missed.map(m => this.load(m).then(accept, () => [])))) this.tracker.add(v)
    this.tracker.add(accept(latest)); this.snapshot = newest
    if (late) throw late
  }
}

async function download(ms: number, routes: Map<number, Route>): Promise<Snapshot> {
  const r = await fetch(HOST + minutePath(ms), { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`${r.status}`)
  const raw = await unbrotli(Buffer.from(await r.arrayBuffer()), { maxOutputLength: 64 << 20 })
  return { visits: readVisits(JSON.parse(raw.toString('utf8')), routes), out: Date.parse(r.headers.get('last-modified') ?? '') || Date.now() }
}
