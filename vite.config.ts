import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { PACKED, packed } from './scripts/pack.ts'

// The map data keeps its file names, so its address carries a fingerprint and can be cached for good.
const hash = createHash('sha256')
for (const d of ['public/data', 'public/models', 'public/models/landmarks']) for (const f of readdirSync(d).sort()) if (f.includes('.')) hash.update(readFileSync(`${d}/${f}`))
for (const f of ['src/shared/pack.ts', 'scripts/pack.ts']) hash.update(readFileSync(f))

export default defineConfig({
  plugins: [{
    name: 'packed-map',
    // The scripts keep the plain files; what the page downloads is packed, both here and in the build.
    configureServer(server) { server.middlewares.use((req, res, next) => { const n = req.url?.match(/^\/data\/(\w+)\.bin/)?.[1]; if (n && PACKED.includes(n)) { res.setHeader('Content-Type', 'application/octet-stream'); res.end(packed('public/data', n)) } else next() }) },
    writeBundle(o) { for (const n of PACKED) writeFileSync(`${o.dir}/data/${n}.bin`, packed('public/data', n)) },
  }],
  define: { __DATA__: JSON.stringify(hash.digest('hex').slice(0, 10)) },
  server: { port: 5187, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { target: 'es2022', cssTarget: ['chrome111', 'safari16.4', 'firefox114'], chunkSizeWarningLimit: 1200 },
  worker: { format: 'es' },
})
