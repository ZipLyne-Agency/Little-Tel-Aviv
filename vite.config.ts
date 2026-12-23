import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// The map data keeps its file names, so its address carries a fingerprint and can be cached for good.
const hash = createHash('sha256')
for (const d of ['public/data', 'public/models', 'public/models/landmarks']) for (const f of readdirSync(d).sort()) if (f.includes('.')) hash.update(readFileSync(`${d}/${f}`))

export default defineConfig({
  define: { __DATA__: JSON.stringify(hash.digest('hex').slice(0, 10)) },
  server: { port: 5187, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { target: 'es2022', cssTarget: ['chrome111', 'safari16.4', 'firefox114'], chunkSizeWarningLimit: 1200 },
  worker: { format: 'es' },
})
