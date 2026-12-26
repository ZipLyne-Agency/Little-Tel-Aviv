import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { StreetCache } from './mobility.ts'
import { readFile, stat } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Feed } from './feed.ts'
import { readRoutes } from '../src/shared/routes.ts'

import { SkyCache } from './sky.ts'
const sky = new SkyCache()
const port = Number(process.env.PORT ?? 8787), host = process.env.HOST ?? '127.0.0.1'
let streetDb: DatabaseSync | undefined
const streets = new StreetCache({
  preview: ['127.0.0.1', '::1', 'localhost'].includes(host) ? {
    lime: process.env.MOBILITY_LIME === '1', bird: process.env.MOBILITY_BIRD === '1',
    dott: process.env.MOBILITY_DOTT === '1', waze: process.env.MOBILITY_WAZE === '1',
  } : undefined,
  sql(query, ...args) {
    if (!streetDb) {
      const dir = join(homedir(), 'Library', 'Caches', 'little-tel-aviv')
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      streetDb = new DatabaseSync(join(dir, 'streets.sqlite'))
    }
    return streetDb.prepare(query).all(...args)
  },
})
const root = fileURLToPath(new URL('..', import.meta.url)), dist = join(root, 'dist'), data = join(root, 'public/data')
const lines = readFileSync(join(data, 'lines.bin'))
const feed = new Feed(readRoutes(JSON.parse(readFileSync(join(data, 'routes.json'), 'utf8')), new Int16Array(lines.buffer.slice(lines.byteOffset, lines.byteOffset + lines.byteLength))))

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' }
let live: { at: number; body: Buffer } | undefined
const files = new Map<string, { m: number; body: Buffer; gz: boolean }>()

const server = createServer(async (req, res) => {
  try {
    let path: string, version: boolean
    try { const u = new URL(req.url ?? '/', 'http://x'); path = decodeURIComponent(u.pathname); version = u.searchParams.has('v') } catch { return void res.writeHead(400).end() }
    const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding']))
    if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end()
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (path === '/api/mobility' || path === '/api/traffic') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      return void res.end(await streets.read(path === '/api/mobility' ? 'mobility' : 'traffic'))
    }
    if (path === '/api/weather' || path === '/api/flights') {
      res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'})
      return void res.end(await sky.read(path === '/api/weather' ? 'weather' : 'flights'))
    }
    if (path === '/api/live') {
      if (!live || Date.now() - live.at > 2000) live = { at: Date.now(), body: gzipSync(JSON.stringify(await feed.get())) }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-cache', 'X-Now': String(Date.now()) })
      return void res.end(live.body)
    }
    const file = normalize(join(dist, path === '/' ? 'index.html' : path))
    if (!file.startsWith(dist + sep)) return void res.writeHead(404).end()
    const s = await stat(file).catch(() => undefined)
    if (!s?.isFile()) return void res.writeHead(404).end()
    let f = files.get(file)
    if (f?.m !== s.mtimeMs) {
      const raw = await readFile(file), gz = !/\.woff2?$/.test(file)
      f = { m: s.mtimeMs, gz, body: gz ? gzipSync(raw) : raw }
      files.set(file, f)
    }
    const tag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`
    res.setHeader('ETag', tag)
    res.setHeader('Cache-Control', path.startsWith('/assets/') || (version && /^\/(data|models)\//.test(path)) ? 'public, max-age=31536000, immutable' : 'no-cache')
    if (req.headers['if-none-match'] === tag) return void res.writeHead(304).end()
    if (f.gz && !gzip) return void res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file))
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', ...(f.gz ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) })
    res.end(f.body)
  } catch (e) {
    console.error(e)
    if (!res.headersSent) res.writeHead(502)
    res.end()
  }
})
server.listen(port, host, () => console.log(`http://${host}:${port}`))
