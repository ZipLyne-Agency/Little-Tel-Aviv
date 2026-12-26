import { crossings, walks, walls, type StreetMeta } from './population-streets.ts'
import { unpack } from './shared/pack.ts'

// Reuse the city's versioned, immutable assets in the HTTP cache. Never take
// ownership of buffers the map renderer still needs.
async function asset(name: string) {
  const response = await fetch(`/data/${name}?v=${__DATA__}`, { cache: 'force-cache' })
  if (!response.ok) throw new Error(name)
  return response
}
async function init() {
  const [meta, ground, buildings, paint] = await Promise.all([
    asset('city.json').then(r => r.json() as Promise<StreetMeta>),
    asset('ground.bin').then(r => r.arrayBuffer()).then(unpack),
    asset('buildings.bin').then(r => r.arrayBuffer()).then(unpack),
    asset('paint.bin').then(r => r.arrayBuffer()),
  ])
  const zebra = crossings(new Float32Array(paint))
  postMessage({ zebra }, { transfer: [zebra.buffer] })
  const blocked = walls(meta, buildings), tiles = meta.ground.road.slice()
  onmessage = ({ data: [x, z] }: MessageEvent<[number, number]>) => {
    for (let i = tiles.length - 1; i >= 0; i--) {
      const tile = tiles[i]
      if (Math.abs(tile[0] - x) > 1950 || Math.abs(tile[1] - z) > 1950) continue
      tiles.splice(i, 1)
      const paths = walks(tile, ground, blocked)
      postMessage({ paths, tile: meta.ground.road.indexOf(tile) }, { transfer: [paths.buffer] })
    }
    if (!tiles.length) close()
  }
  postMessage({ ready: true })
}
void init().catch(() => close())
