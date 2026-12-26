import type { LiveFeed, Vehicle } from './live.ts'
import type { RawStop } from './shared/routes.ts'

// Flat calls: stop index, arrival offset, departure offset, pickup/dropoff bits.
// Starts: local departure seconds, active service days (little-endian 32-bit words).
type Pattern = [calls: number[], starts: (number | number[])[]]
export interface ServiceCalendar {
  first: string
  cutoff: (number | null)[]
  routes: Record<number, Pattern[]>
}
export interface Departure { vehicle: Vehicle; stop: number; at: number; delay?: number }
export interface Bunch { front: Departure; back: Departure; gap: number; followingGap?: number }
export interface Connection { from: Departure; to: Departure; meters: number; walk: number; wait: number }
export interface LastDeparture { route: number; date: string; seconds: number }

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
})
const dayMs = 86400000
function local(at: number, calendar: ServiceCalendar) {
  const [date, time] = clock.format(at * 1000).split(' ')
  const [h, m, s] = time.split(':').map(Number)
  return { day: (Date.parse(date) - Date.parse(calendar.first)) / dayMs, seconds: h * 3600 + m * 60 + s }
}
function active(mask: number | number[], day: number) {
  if (day < 0) return false
  const word = typeof mask === 'number' ? (day < 32 ? mask : 0) : mask[day >>> 5]
  return !!(word & (1 << (day % 32)))
}

// Match an advertised origin, never the nearest scheduled trip to the observed vehicle.
function match(patterns: Pattern[], day: number, seconds: number) {
  let found: number[] | undefined
  for (const [calls, starts] of patterns) {
    for (let i = 0; i < starts.length; i += 2) {
      const delta = (starts[i] as number) - seconds
      if (delta < 0 || delta % 86400 || !active(starts[i + 1], day - delta / 86400)) continue
      if (found) return undefined
      found = calls
    }
  }
  return found
}

function lastAt(calendar: ServiceCalendar, day: number, stop: number, friday: boolean) {
  if (friday) {
    const weekday = new Date(Date.parse(calendar.first) + day * dayMs).getUTCDay()
    day += (5 - weekday + 7) % 7
  }
  if (day < 0 || day >= calendar.cutoff.length) return []
  const date = new Date(Date.parse(calendar.first) + day * dayMs).toISOString().slice(0, 10)
  const limit = friday ? calendar.cutoff[day] : Infinity
  if (limit == null) return []
  const result: LastDeparture[] = []
  for (const [id, patterns] of Object.entries(calendar.routes)) {
    let last = -1
    for (const [calls, starts] of patterns) {
      for (let j = 0; j < calls.length; j += 4) {
        if (calls[j] !== stop || !(calls[j + 3] & 1)) continue
        for (let i = starts.length - 2; i >= 0; i -= 2) {
          const departure = (starts[i] as number) + calls[j + 2]
          if (departure <= last) break
          if (departure < limit && active(starts[i + 1], day)) { last = departure; break }
        }
      }
    }
    if (last >= 0) result.push({ route: Number(id), date, seconds: last })
  }
  return result.sort((a, b) => a.seconds - b.seconds)
}

function bunching(boards: Map<number, Departure[]>) {
  const pairs = new Map<string, Bunch>()
  for (const board of boards.values()) {
    const groups = new Map<number, Departure[]>()
    for (const d of board) {
      const key = d.vehicle.route.id
      const line = groups.get(key) ?? []
      line.push(d)
      groups.set(key, line)
    }
    for (const line of groups.values()) {
      for (let i = 1; i < line.length; i++) {
        const front = line[i - 1], back = line[i], next = line[i + 1]
        const gap = back.at - front.at
        if (gap > 120) continue
        const key = JSON.stringify([front.vehicle.id, back.vehicle.id])
        const earlier = pairs.get(key)
        if (!earlier || earlier.front.at > front.at)
          pairs.set(key, { front, back, gap, followingGap: next && next.at - back.at })
      }
    }
  }
  return [...pairs.values()].sort((a, b) => (b.followingGap ?? 0) - (a.followingGap ?? 0) || a.gap - b.gap)
}

type Feed = Pick<LiveFeed, 'vehicles' | 'arrival' | 'now' | 'stale'>
/** One snapshot for all map panels. Unix seconds and elapsed seconds throughout. */
export function analyzeTransit(feed: Feed, stops: RawStop[], calendar?: ServiceCalendar) {
  const now = feed.now()
  const boards = new Map<number, Departure[]>()
  const rides = new Map<string, Departure[]>()
  for (const vehicle of feed.vehicles.values()) {
    const { fixes, route } = vehicle
    const position = fixes.at(-1)
    if (position == null || !Number.isFinite(position) || fixes.length < 2 || feed.stale(vehicle)) continue
    const patterns = calendar?.routes[route.id] ?? []
    const start = vehicle.departs
    const origin = calendar && start && Number.isFinite(start) ? local(start, calendar) : undefined
    const exact = origin ? match(patterns, origin.day, origin.seconds) : undefined
    const permissions = new Map<number, number>()
    const offsets = new Map<number, number | undefined>()
    for (const [calls] of patterns) {
      if (exact && calls !== exact) continue
      for (let i = 0; i < calls.length; i += 4) {
        const stop = calls[i]
        permissions.set(stop, (permissions.get(stop) ?? 0) | calls[i + 3])
        // A repeated stop does not uniquely identify the scheduled call.
        if (exact) offsets.set(stop, offsets.has(stop) ? undefined : i)
      }
    }
    const ride: Departure[] = []
    rides.set(vehicle.id, ride)
    const seen = new Set<number>()
    for (const call of route.stops) {
      if (call.s < position || seen.has(call.stop) || !stops[call.stop]) continue
      const at = feed.arrival(vehicle, call.s)
      if (!Number.isFinite(at) || at < now || at > now + 3600) continue
      const d: Departure = { vehicle, stop: call.stop, at }
      const flags = permissions.get(call.stop) ?? (patterns.length ? 0 : 3)
      const offset = offsets.get(call.stop)
      let dwell = 0
      if (start && exact && offset !== undefined) {
        d.delay = at - (start + exact[offset + 1])
        dwell = Math.max(0, exact[offset + 2] - exact[offset + 1])
      }
      seen.add(call.stop)
      if (flags & 2) ride.push(d)
      if (flags & 1) {
        const board = boards.get(call.stop) ?? []
        board.push(dwell ? { ...d, at: at + dwell } : d)
        boards.set(call.stop, board)
      }
    }
  }
  for (const board of boards.values()) board.sort((a, b) => a.at - b.at)

  function connections(v: Vehicle) {
    const best = new Map<number, Connection>()
    for (const from of (rides.get(v.id) ?? []).slice(0, 5)) {
      if (from.at > now + 1200) break
      const [, , , x, z] = stops[from.stop]
      for (const [stop, board] of boards) {
        const meters = Math.ceil(Math.hypot(x - stops[stop][3], z - stops[stop][4]))
        if (meters > 300) continue
        // Allow for crossings, indirect paths and boarding even at the same stop.
        const walk = 60 + Math.ceil(meters * 1.3 / 1.2)
        for (const to of board) {
          const wait = to.at - from.at, route = to.vehicle.route
          if (wait > 1200) break
          if (wait < walk || to.vehicle.id === v.id || (route.agency === v.route.agency && route.short === v.route.short)) continue
          const previous = best.get(route.id)
          if (!previous || to.at < previous.to.at || (to.at === previous.to.at && meters < previous.meters))
            best.set(route.id, { from, to, meters, walk, wait })
        }
      }
    }
    return [...best.values()].sort((a, b) => a.to.at - b.to.at || a.walk - b.walk)
  }
  return {
    board: (stop: number): Departure[] => boards.get(stop) ?? [],
    bunches: bunching(boards),
    connections,
    last: (stop: number, friday = false): LastDeparture[] =>
      calendar ? lastAt(calendar, local(now, calendar).day, stop, friday) : []
  }
}
