import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { StreetCache } from '../server/mobility.ts'
import type { Mobility, Traffic } from '../src/shared/mobility.ts'

const now = Date.parse('2026-12-24T17:33:08Z')
const stamp = '24/12/2026 19:33:08'
const xy = [34.78, 32.08]
const point = (properties: object, coordinates = xy) => ({ properties, geometry: { type: 'Point', coordinates } })
const station = { Shem_tachana: 'A', date_import: stamp, free_bikes: 0, free_bikesE: '4', guid: 'private' }
const garage = { shem_chenyon: 'B', status_chenyon: 'פעיל', UniqueId: stamp, taarif_yom: '25' }
const line = [xy, [34.79, 32.09]]
const work = { properties: { t_ktovet: 'C', date_start: '24/12/2026', date_end: '25/12/2026', time_start: '21:00', time_end: '05:00' },
  geometry: { type: 'MultiLineString', coordinates: [line, [xy, [0, 0], xy]] } }
function fixture() {
  const db = new DatabaseSync(':memory:')
  const hits: string[] = []
  const f = {
    now, hits, reply: (url: string): Response => Response.json({ features: url.includes('/835/') ? [point(station)] :
      url.includes('/970/') ? [point(garage)] : [work] }),
    cache(preview = {}) {
      return new StreetCache({ preview, clock: () => f.now,
        sql: (query, ...args) => db.prepare(query).all(...args),
        request: async input => { hits.push(String(input)); return f.reply(String(input)) },
      })
    },
  }
  return f
}
const mobility = async (cache: StreetCache): Promise<Mobility> => JSON.parse(await cache.read('mobility'))
const traffic = async (cache: StreetCache): Promise<Traffic> => JSON.parse(await cache.read('traffic'))

test('one request per mandatory layer across concurrent clients and cold starts, no private fields', async () => {
  const f = fixture(), cache = f.cache()
  const [m] = await Promise.all(Array.from({ length: 50 }, () => mobility(cache)))
  assert.deepEqual(m.bikes, [{ lon: xy[0], lat: xy[1], name: 'A', at: now, bikes: 0, ebikes: 4 }])
  assert.equal(m.garages[0].status, 'unknown')
  assert.deepEqual(m.sources.map(s => s.state), ['fresh', 'fresh', 'off', 'off', 'off'])
  assert.deepEqual(await mobility(f.cache()), m)
  const t = await traffic(cache)
  assert.equal(t.works.length, 1)
  assert.deepEqual(t.works[0].line, line)
  assert.equal(t.works[0].from, '21:00')
  assert.equal(t.sources[0].partial, true)
  assert.deepEqual(t.sources.map(s => s.state), ['fresh', 'off', 'off'])
  assert.equal(f.hits.length, 3)
  assert.ok(f.hits.every(u => u.startsWith('https://gisn.tel-aviv.gov.il/')))
})

test('failures back off independently, preserve original timestamps, and expire across restarts', async () => {
  const f = fixture(), first = f.reply
  await mobility(f.cache())
  f.now += 60000
  f.reply = url => url.includes('/835/') ? new Response('bad json') : first(url)
  const m = await mobility(f.cache())
  assert.equal(m.sources[0].state, 'stale')
  assert.equal(m.sources[0].fetchedAt, now)
  assert.equal(m.bikes[0].at, now)
  assert.equal(m.sources[1].state, 'fresh')
  f.now += 60000
  await mobility(f.cache())
  f.now += 60000
  await mobility(f.cache())
  assert.equal(f.hits.filter(u => u.includes('/835/')).length, 3)
  f.now = now + 30 * 60000
  const expired = await mobility(f.cache())
  assert.deepEqual(expired.bikes, [])
  assert.equal(expired.sources[0].state, 'failed')
  assert.equal(expired.sources[1].state, 'stale')
})

test('an unconfirmed reservation blocks I/O and survives loss of the first cache', async () => {
  const db = new DatabaseSync(':memory:')
  let requests = 0
  const options = { sql: (query: string, ...args: (string | number)[]) => db.prepare(query).all(...args),
    clock: () => now, request: async () => { requests++; return Response.json({ features: [] }) } }
  const broken = new StreetCache({ ...options, flush: async () => { throw new Error('storage unavailable') } })
  assert.equal((await traffic(broken)).sources[0].state, 'failed')
  assert.equal((await traffic(new StreetCache(options))).sources[0].state, 'failed')
  assert.equal(requests, 0)
})

test('GBFS flags, age, provider type, persisted TTL and privacy', async () => {
  const f = fixture(), first = f.reply
  const bike = { lon: xy[0], lat: xy[1], last_reported: now / 1000, is_disabled: false, is_reserved: false,
    bike_id: 'private', rental_uris: { web: 'javascript:private' }, current_range_meters: 400, current_fuel_percent: 0.4 }
  f.reply = url => url.includes('gisn.') ? first(url) : Response.json({ ttl: 300, data: { bikes: [
    { ...bike, vehicle_type_id: url.includes('lime.') ? '3' : 'dott_scooter' },
    { ...bike, is_disabled: true }, { ...bike, is_reserved: true }, { ...bike, last_reported: 1 }, { ...bike, lat: null },
  ] } })
  const flags = { lime: true, bird: true, dott: true }
  const m = await mobility(f.cache(flags))
  assert.deepEqual(m.rentals.map(r => [r.provider, r.kind]), [['lime', 'ebike'], ['bird', 'scooter'], ['dott', 'scooter']])
  assert.ok(!JSON.stringify(m).includes('private'))
  f.now += 240000
  await mobility(f.cache(flags))
  assert.equal(f.hits.filter(u => !u.includes('gisn.')).length, 3)
  assert.deepEqual((await mobility(f.cache())).rentals, [])
})

test('Dott requires matching mobile rental destinations and a valid fuel fraction', async () => {
  const f=fixture(), first=f.reply, id='12345678-1234-1234-1234-123456789abc'
  const base='https://go.ridedott.com/vehicles/'+id+'?platform='
  const bike={lon:xy[0],lat:xy[1],last_reported:now/1000,is_disabled:false,is_reserved:false,vehicle_type_id:'dott_scooter',
    rental_uris:{ios:base+'ios',android:base+'android'},current_fuel_percent:.62}
  f.reply=url=>url.includes('gisn.')?first(url):Response.json({data:{bikes:[bike,
    {...bike,current_fuel_percent:120,rental_uris:{...bike.rental_uris,ios:'https://example.org/vehicles/'+id+'?platform=ios'}},
    {...bike,rental_uris:{...bike.rental_uris,android:base.replace('12345678','87654321')+'android'}}]}})
  const m=await mobility(f.cache({dott:true}))
  assert.deepEqual(m.rentals.map(r=>[r.dottTarget,r.battery]),[[id,.62],[undefined,null],[undefined,.62]])
})

test('Waze uses reported geometry and times only, roadworks can fail independently', async () => {
  const f = fixture()
  f.reply = url => Response.json({ features: url.includes('/852/') ? [point({})] : url.includes('/892/') ?
    [{ properties: { street: 'A', speedKMH: 12, length: 500, delay: 360, level: 3, pubMillis: String(now) },
      geometry: { type: 'LineString', coordinates: line } }] :
    [point({ street: 'B', type: 'HAZARD', pubMillis: String(now) }), point({ type: 'JAM', pubMillis: '0' })] })
  const t = await traffic(f.cache({ waze: true }))
  assert.deepEqual(t.sources.map(s => s.state), ['failed', 'fresh', 'fresh'])
  assert.deepEqual(t.jams[0], { line, at: now, street: 'A', speedKmh: 12, lengthM: 500, delayS: 360, level: 3 })
  assert.equal(t.incidents.length, 1)
  assert.equal(t.incidents[0].at, now)
})

test('summer offset, invalid counts and impossible dates', async () => {
  const f = fixture()
  f.now = Date.parse('2026-07-01T10:00:00Z')
  const valid = { ...station, date_import: '01/07/2026 13:00:00' }
  f.reply = () => Response.json({ features: [point(valid), point({ ...valid, free_bikes: null }),
    point({ ...valid, date_import: '31/06/2026 13:00:00' }), point(valid, [0, 0])] })
  const m = await mobility(f.cache())
  assert.deepEqual(m.bikes.map(b => b.at), [f.now])
  assert.ok(m.sources[0].partial)
})

test('limits streamed payload and respects 429 cooldown after restart', async () => {
  const f = fixture()
  f.reply = url => url.includes('/835/') ? new Response(null, { status: 429, headers: { 'Retry-After': '600' } }) :
    new Response(JSON.stringify({ features: [point(garage)], padding: ' '.repeat(8 * 1024 * 1024) }))
  const m = await mobility(f.cache())
  assert.deepEqual(m.sources.slice(0, 2).map(s => s.state), ['failed', 'failed'])
  f.now += 120000
  await mobility(f.cache())
  assert.equal(f.hits.filter(u => u.includes('/835/')).length, 1)
})
