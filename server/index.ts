import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Feed } from './feed.ts'
import { readRoutes } from '../src/shared/routes.ts'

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
const port = Number(process.env.PORT ?? 8787), host = process.env.HOST ?? '127.0.0.1'
server.listen(port, host, () => console.log(`http://${host}:${port}`))
