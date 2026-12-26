import { DurableObject } from 'cloudflare:workers'
import { Feed } from '../server/feed.ts'
import { StreetCache, type StreetRoute } from '../server/mobility.ts'
import { readRoutes } from '../src/shared/routes.ts'

import { SkyCache, type Source } from '../server/sky.ts'
interface Env { ASSETS: Fetcher; FEED: DurableObjectNamespace<LiveFeed>; LIMIT: RateLimit }

/** The one shared copy of the live feed. It runs while someone is watching and goes away a minute or two after. */
export class LiveFeed extends DurableObject<Env> {
  private readonly streets = new StreetCache({
    sql: (query, ...args) => this.ctx.storage.sql.exec(query, ...args).toArray(),
    flush: () => this.ctx.storage.sync(),
  })
  street(route: StreetRoute) { return this.streets.read(route) }
  private readonly observation = new SkyCache()
  sky(source: Source) { return this.observation.read(source, this.ctx.storage) }
  private feed: Promise<Feed> | undefined
  private last = { at: 0, body: '' }

  private async open(): Promise<Feed> {
    const [raw, lines] = await Promise.all(['routes.json', 'lines.bin'].map(async f => {
      const r = await this.env.ASSETS.fetch(`https://assets/data/${f}`)
      if (!r.ok) throw new Error(`${f} ${r.status}`)
      return r
    }))
    return new Feed(readRoutes(await raw.json(), new Int16Array(await lines.arrayBuffer())))
  }
  async live(): Promise<string> {
    this.feed ??= this.open().catch(e => { this.feed = undefined; throw e })
    const feed = await this.feed
    if (Date.now() - this.last.at > 2000) this.last = { body: JSON.stringify(await feed.get()), at: Date.now() }
    return this.last.body
  }
}

/** Only the live feed and the first page come through here. The rest are static files, unless no such file exists. */
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url)
    if (url.protocol === 'http:' && url.hostname.endsWith('.ziplyne.agency')) return Response.redirect(`https://${url.host}${url.pathname}${url.search}`, 308)
    if (url.pathname === '/') return env.ASSETS.fetch(req)
    if (!['/api/live','/api/weather','/api/flights','/api/mobility','/api/traffic'].includes(url.pathname)) return new Response('Not found', { status: 404 })
    if (req.method !== 'GET') return new Response(null, { status: 405 })
    if (!(await env.LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') ?? '' })).success) return new Response(null, { status: 429 })
    // One fixed key: whatever is added to the address, each Cloudflare location asks the feed once in five seconds.
    const key = new Request(`${url.origin}${url.pathname}`)
    let r = await caches.default.match(key)
    if (!r) {
      // Cloudflare moves or restarts the object now and then, which fails whoever is asking at that moment: ask once more.
      const object = () => env.FEED.getByName('tel-aviv', { locationHint: 'me' })
      const body = url.pathname === '/api/live' ? await object().live().catch(()=>object().live()) :
        url.pathname === '/api/mobility' ? await object().street('mobility') :
        url.pathname === '/api/traffic' ? await object().street('traffic') :
        await object().sky(url.pathname === '/api/weather' ? 'weather' : 'flights')
      r = new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0, s-maxage=5', 'X-Content-Type-Options': 'nosniff' } })
      ctx.waitUntil(caches.default.put(key, r.clone()))
    }
    // The page sets its clock by this, and a cached answer would be up to five seconds slow.
    r = new Response(r.body, r); r.headers.set('X-Now', String(Date.now()))
    return r
  },
} satisfies ExportedHandler<Env>
