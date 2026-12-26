import type { BikeStation, Garage, Rental, Incident, Jam, Roadwork, Mobility, Traffic, StreetSource, StreetStatus } from '../src/shared/mobility.ts'

const layers = { bikes: 835, garages: 970, works: 852, jams: 892, incidents: 891 }
const gbfs = {
  lime: 'https://data.lime.bike/api/partners/v2/gbfs/tel_aviv/free_bike_status',
  bird: 'https://mds.bird.co/gbfs/v2/public/tel-aviv/free_bike_status.json',
  dott: 'https://gbfs.api.ridedott.com/public/v2/tel-aviv/free_bike_status.json',
}
type Provider = keyof typeof gbfs
type Row = BikeStation | Garage | Rental | Incident | Jam | Roadwork
type Fields = Record<string, unknown>
type Batch = { rows: Row[]; partial: boolean }
const minute = 60_000
// Minimum request interval, observation freshness and absolute expiry in minutes.
const policy: Record<StreetSource, [number, number, number]> = {
  bikes: [1, 10, 30], garages: [1, 15, 45], works: [15, 15, 60],
  lime: [1, 5, 15], bird: [1, 5, 15], dott: [5, 10, 20],
  jams: [1, 5, 15], incidents: [1, 30, 120],
}
function endpoint(source: StreetSource) {
  if (source in gbfs) return gbfs[source as Provider]
  return `https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/${layers[source as keyof typeof layers]}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`
}
function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {}
}
function label(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, 240) : ''
}
function numeric(value: unknown) {
  return typeof value === 'number' || (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) ? Number(value) : NaN
}
function optional(value: unknown, max: number) {
  const n = numeric(value)
  return n >= 0 && n <= max ? n : null
}
function position(pair: unknown): [number, number] | null {
  if (!Array.isArray(pair)) return null
  const lon = numeric(pair[0]), lat = numeric(pair[1])
  return lon >= 34.7 && lon <= 34.915 && lat >= 31.985 && lat <= 32.2 ? [lon, lat] : null
}

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
// Round-trip both offsets. Reject nonexistent and ambiguous wall times.
function israelTime(value: unknown) {
  const stamp = label(value)
  const parts = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d):(\d\d)$/.exec(stamp)
  if (!parts) return NaN
  const [, d, m, y, h, min, s] = parts.map(Number)
  const wall = Date.UTC(y, m - 1, d, h, min, s)
  const matches = [wall - 7200000, wall - 10800000].filter(at => clock.format(at).replace(',', '') === stamp)
  return matches.length === 1 ? matches[0] : NaN
}
const garageStates = new Map<string, Garage['status']>([
  ['פנוי', 'available'], ['מלא', 'full'], ['מעט', 'limited'], ['סגור', 'closed'],
])
function pointRow(source: StreetSource, p: Fields, lon: number, lat: number): Row | null {
  if (source === 'bikes') {
    const bikes = numeric(p.free_bikes), ebikes = numeric(p.free_bikesE)
    if (![bikes, ebikes].every(n => Number.isSafeInteger(n) && n >= 0)) return null
    return { lon, lat, at: israelTime(p.date_import), name: label(p.Shem_tachana), bikes, ebikes }
  }
  if (source === 'garages') return {
    lon, lat, at: israelTime(p.UniqueId), name: label(p.shem_chenyon),
    status: garageStates.get(label(p.status_chenyon)) ?? 'unknown', rate: label(p.taarif_yom),
  }
  if (source === 'incidents' && label(p.type)) return {
    lon, lat, at: numeric(p.pubMillis), street: label(p.street), type: label(p.type), subtype: label(p.subtype),
  }
  return null
}
function lineRow(source: StreetSource, p: Fields, line: [number, number][]): Row | null {
  if (source === 'works') {
    const start = label(p.date_start), end = label(p.date_end)
    if (![start, end].every(d => Number.isFinite(israelTime(d + ' 12:00:00')))) return null
    return { line, street: label(p.t_ktovet), work: label(p.mahut_avoda), lanes: label(p.tzimtzum_netivim),
      start, end, from: label(p.time_start), to: label(p.time_end) }
  }
  const speedKmh = numeric(p.speedKMH), lengthM = numeric(p.length), delayS = numeric(p.delay), level = numeric(p.level)
  if (![speedKmh, lengthM, delayS, level].every(Number.isFinite) || speedKmh < 0 || lengthM < 0 || level < 0 || level > 5) return null
  return { line, street: label(p.street), at: numeric(p.pubMillis), speedKmh, lengthM, delayS, level }
}
function rental(provider: Provider, p: Fields): Rental | null {
  const xy = position([p.lon, p.lat]), type = label(p.vehicle_type_id)
  if (!xy || (provider === 'lime' && type !== '2' && type !== '3') || (provider === 'dott' && type !== 'dott_scooter')) return null
  const links = fields(p.rental_uris)
  const target = provider === 'dott' && /^https:\/\/go\.ridedott\.com\/vehicles\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\?platform=ios$/i.exec(label(links.ios))?.[1]
  const dottTarget = target && links.android === 'https://go.ridedott.com/vehicles/'+target+'?platform=android' ? target : undefined
  return { provider, dottTarget, lon: xy[0], lat: xy[1], at: numeric(p.last_reported) * 1000,
    kind: provider === 'lime' && type === '3' ? 'ebike' : 'scooter',
    rangeM: optional(p.current_range_meters, 1_000_000), battery: optional(p.current_fuel_percent, 1) }
}

function parse(source: StreetSource, data: Fields, now: number): Batch {
  const rentals = source in gbfs
  const entries = rentals ? fields(data.data).bikes : data.features
  if (!Array.isArray(entries) || data.error || entries.length > 30000) throw new Error('Invalid street feed')
  const rows: Row[] = []
  let partial = !!data.exceededTransferLimit || !!fields(data.properties).exceededTransferLimit
  let bytes = 0, skipped = 0
  const encoder = new TextEncoder()
  function add(row: Row | null) {
    if (!row || ('at' in row && !(row.at <= now + minute && row.at > now - policy[source][2] * minute))) {
      partial = true
      return
    }
    bytes += encoder.encode(JSON.stringify(row)).length + 1
    if (bytes <= 1_000_000) rows.push(row)
    else partial = true
  }
  for (const entry of entries) {
    if (bytes > 1_000_000) break
    const feature = fields(entry)
    if (rentals) {
      if (feature.is_disabled === true || feature.is_reserved === true || feature.is_disabled === 1 || feature.is_reserved === 1) {
        skipped++
        continue
      }
      const flag = (v: unknown) => v === false || v === 0
      add(flag(feature.is_disabled) && flag(feature.is_reserved) ? rental(source as Provider, feature) : null)
      continue
    }
    const p = fields(feature.properties), geo = fields(feature.geometry), coords = geo.coordinates
    if (source === 'works' || source === 'jams') {
      const lines = geo.type === 'MultiLineString' ? coords : geo.type === 'LineString' ? [coords] : null
      if (!Array.isArray(lines) || !lines.length) { partial = true; continue }
      for (const part of lines) {
        if (bytes > 1_000_000) break
        if (!Array.isArray(part) || part.length < 2 || part.length > 5000) { partial = true; continue }
        const line = part.map(position)
        // Dropping a bad vertex would draw a new segment across the gap.
        add(line.every(x => x !== null) ? lineRow(source, p, line) : null)
      }
    } else {
      const xy = geo.type === 'Point' && position(coords)
      add(xy ? pointRow(source, p, xy[0], xy[1]) : null)
    }
  }
  if (!rows.length && (entries.length > skipped || source === 'bikes' || source === 'garages')) throw new Error('No usable records')
  return { rows, partial }
}

async function boundedJson(response: Response) {
  const limit = 8 * 1024 * 1024
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new Error('Invalid body size')
  }
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let size = 0, body = ''
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    size += chunk.value.length
    if (size > limit) {
      await reader.cancel()
      throw new Error('Street feed too large')
    }
    body += decoder.decode(chunk.value, { stream: true })
  }
  return fields(JSON.parse(body + decoder.decode()))
}

export type StreetRoute = 'mobility' | 'traffic'
type Sql = (query: string, ...args: (string | number)[]) => Record<string, unknown>[]
type Options = {
  sql: Sql
  flush?: () => Promise<void>
  preview?: Partial<Record<Provider | 'waze', boolean>>
  request?: typeof fetch
  clock?: () => number
}
type Snapshot = Batch & { fetchedAt: number | null; until: number; failures: number }
type Result = { status: StreetStatus; rows: Row[] }
const groups: Record<StreetRoute, StreetSource[]> = {
  mobility: ['bikes', 'garages', 'lime', 'bird', 'dott'], traffic: ['works', 'jams', 'incidents'],
}
function snapshot(record: Record<string, unknown>): Snapshot {
  const batch: Batch = record.body ? JSON.parse(String(record.body)) : { rows: [], partial: false }
  return { ...batch, fetchedAt: record.fetched as number | null, until: Number(record.until), failures: Number(record.failures) }
}
function empty(source: StreetSource, state: 'failed' | 'off'): Result {
  return { rows: [], status: { source, state, fetchedAt: null, retryAt: null, partial: false } }
}
function visible(source: StreetSource, sample: Snapshot, now: number): Result {
  const { fetchedAt, until, failures, partial } = sample
  const [, fresh, expiry] = policy[source]
  const expired = !fetchedAt || now - fetchedAt >= expiry * minute
  const rows = expired ? [] : sample.rows.filter(row => !('at' in row) || now - row.at < expiry * minute)
  const failed = expired || (!rows.length && sample.rows.length > 0)
  const stale = failures > 0 || rows.some(row => 'at' in row && now - row.at >= fresh * minute)
  return { rows, status: { source, fetchedAt, retryAt: until, partial: partial || rows.length !== sample.rows.length,
    state: failed ? 'failed' : stale ? 'stale' : 'fresh' } }
}

/** One row per provider. Reserve before network I/O, even on a cold start.
 * The conditional write also arbitrates between overlapping local processes. */
export class StreetCache {
  private options: Options
  private pending = new Map<StreetRoute, Promise<string>>()
  private latest = new Map<StreetSource, Snapshot>()
  private initialized = false
  constructor(options: Options) { this.options = options }
  read(route: StreetRoute): Promise<string> {
    const pending = this.pending.get(route)
    if (pending) return pending
    const task = this.collect(route).finally(() => this.pending.delete(route))
    this.pending.set(route, task)
    return task
  }
  private async collect(route: StreetRoute) {
    const results = await Promise.all(groups[route].map(async source => {
      const flag = source === 'jams' || source === 'incidents' ? 'waze' : source in gbfs ? source as Provider : null
      if (flag && !this.options.preview?.[flag]) return empty(source, 'off')
      try { return visible(source, await this.load(source), this.now()) }
      catch { return empty(source, 'failed') }
    }))
    const sources = results.map(r => r.status)
    const [first, second, ...rest] = results
    if (route === 'mobility') return JSON.stringify({ sources, bikes: first.rows as BikeStation[],
      garages: second.rows as Garage[], rentals: rest.flatMap(r => r.rows) as Rental[] } satisfies Mobility)
    return JSON.stringify({ sources, works: first.rows as Roadwork[], jams: second.rows as Jam[],
      incidents: rest[0].rows as Incident[] } satisfies Traffic)
  }
  private now() { return (this.options.clock ?? Date.now)() }
  private async load(source: StreetSource): Promise<Snapshot> {
    const now = this.now(), { sql, flush, request = fetch } = this.options
    const cached = this.latest.get(source)
    if (cached && cached.until > now) return cached
    if (!this.initialized) {
      sql('CREATE TABLE IF NOT EXISTS street_cache (source TEXT PRIMARY KEY, until INTEGER, failures INTEGER, fetched INTEGER, body TEXT)')
      this.initialized = true
    }
    const interval = policy[source][0] * minute
    const [record] = sql(`INSERT INTO street_cache(source, until, failures) VALUES (?, ?, 1)
      ON CONFLICT(source) DO UPDATE SET until = ? + ? * (1 << min(failures, 4)), failures = min(failures + 1, 5)
      WHERE until <= ? RETURNING *`, source, now + interval, now, interval, now)
    if (!record) {
      const saved = snapshot(sql('SELECT * FROM street_cache WHERE source = ?', source)[0])
      this.latest.set(source, saved)
      return saved
    }
    await flush?.()
    const reserved = snapshot(record)
    this.latest.set(source, reserved)
    let batch: Batch
    let ttl = interval
    try {
      const response = await request(endpoint(source), { signal: AbortSignal.timeout(8000), redirect: 'error' })
      if (!response.ok) {
        const retry = response.headers.get('retry-after')
        if (retry || response.status === 429) {
          const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry ?? '') - now
          const until = now + Math.min(86400000, delay > 0 ? delay : 15 * minute)
          sql('UPDATE street_cache SET until = max(until, ?) WHERE source = ? AND until = ?', until, source, reserved.until)
          reserved.until = Math.max(reserved.until, until)
        }
        await response.body?.cancel()
        return reserved
      }
      const data = await boundedJson(response)
      if (source in gbfs && numeric(data.ttl) > 0) ttl = Math.max(interval, Math.min(86400000, numeric(data.ttl) * 1000))
      batch = parse(source, data, this.now())
    } catch { return reserved }
    const fetchedAt = this.now(), until = fetchedAt + ttl
    sql('UPDATE street_cache SET until = ?, failures = 0, fetched = ?, body = ? WHERE source = ? AND until = ?',
      until, fetchedAt, JSON.stringify(batch), source, reserved.until)
    const saved = { ...batch, fetchedAt, until, failures: 0 }
    this.latest.set(source, saved)
    return saved
  }
}
