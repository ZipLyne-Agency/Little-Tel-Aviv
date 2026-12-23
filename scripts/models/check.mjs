// Loads every exported model with three's own GLTFLoader and checks budgets, bounds and attributes. node scripts/models/check.mjs
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
globalThis.self ??= globalThis
const dir = new URL('../../public/models/', import.meta.url), bad = []
let total = 0
const ok = (name, c, why) => { if (!c) bad.push(`${name}: ${why}`) }
async function load(file) {
  const b = readFileSync(new URL(file, dir)); total += b.length
  const g = await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '')
  const meshes = []; g.scene.traverse(o => o.isMesh && meshes.push(o))
  const m = meshes[0], a = m.geometry.attributes, tris = m.geometry.index.count / 3
  ok(file, meshes.length === 1, `${meshes.length} meshes`); ok(file, !Array.isArray(m.material), 'several materials')
  ok(file, a.color && a._part && a.normal, `attributes ${Object.keys(a)}`)
  ok(file, a._part.array instanceof Float32Array && a._part.array.every(v => Number.isInteger(v) && v >= 0 && v <= 7), '_part values')
  ok(file, a.position.array.every(Number.isFinite) && a.normal.array.every(Number.isFinite), 'not finite')
  ok(file, m.matrixWorld.elements.every((v, i) => v === (i % 5 ? 0 : 1)), 'node transform')
  m.geometry.computeBoundingBox()
  return { tris, box: m.geometry.boundingBox, parts: [...new Set(a._part.array)].sort(), kb: b.length / 1024 }
}
const near = (a, b, e) => Math.abs(a - b) <= e
const V = { // name: [budget, length without gangway overlap, overlap allowed, width, top, parts needed]
  'tram-cab': [7000, 7.10, .175, 2.76, 3.69, [0, 2, 3, 4, 5, 6]], 'tram-mid': [7000, 7.45, .35, 2.69, 3.70, [0, 2, 6]], 'tram-mid-panto': [7000, 5.68, .35, 2.69, 5.51, [0, 2, 6]],
  'tram-cab-far': [220, 7.10, 0, 2.66, 3.62, [0, 2, 3, 4, 5]], 'tram-mid-far': [220, 7.45, 0, 2.66, 3.63, [0, 2]], 'tram-mid-panto-far': [220, 5.68, 0, 2.66, 5.5, [0, 2]],
  'bus': [6000, 12.03, 0, 3.04, 3.44, [0, 1, 2, 3, 4, 5, 6]], 'bus-far': [220, 11.99, 0, 2.6, 3.37, [0, 1, 2, 3, 4, 5]],
}
for (const [n, [max, len, lap, wide, top, parts]] of Object.entries(V)) {
  const r = await load(n + '.glb'), s = r.box
  ok(n, r.tris <= max, `${r.tris} triangles`); ok(n, near(s.max.x - s.min.x, len + lap, .03), `length ${s.max.x - s.min.x}`)
  ok(n, near(s.max.z - s.min.z, wide, .03) && near(s.max.y, top, .03) && s.min.y > -.07, `width ${s.max.z - s.min.z} top ${s.max.y} low ${s.min.y}`)
  ok(n, parts.every(p => r.parts.includes(p)), `parts ${r.parts}`)
  console.log(n.padEnd(22), String(r.tris).padStart(5), 'tris', r.kb.toFixed(1).padStart(7), 'KB', 'parts', r.parts.join(''))
}
if (existsSync(new URL('landmarks.json', dir))) {
  const list = JSON.parse(readFileSync(new URL('landmarks.json', dir)))
  for (const l of list) {
    const r = await load(l.file.replace(/^\/?models\//, ''))
    ok(l.name, r.tris <= 9000, `${r.tris} triangles`); ok(l.name, near(r.box.max.y, l.height, .6), `height ${r.box.max.y} vs ${l.height}`); ok(l.name, r.box.min.y > -3, `low ${r.box.min.y}`)
    ok(l.name, [l.x, l.z, l.rotation].every(Number.isFinite) && l.replaces.every(p => p.length === 2), 'placement')
    for (const [x, z] of l.replaces) { const c = Math.cos(l.rotation), s = Math.sin(l.rotation), dx = x - l.x, dz = z - l.z, u = dx * c - dz * s, w = dx * s + dz * c; ok(l.name, u > r.box.min.x - 12 && u < r.box.max.x + 12 && w > r.box.min.z - 12 && w < r.box.max.z + 12, `replaces point ${x},${z} outside`) }
    console.log(l.name.padEnd(22), String(r.tris).padStart(5), 'tris', r.kb.toFixed(1).padStart(7), 'KB', 'height', r.box.max.y.toFixed(1), 'replaces', l.replaces.length)
  }
  ok('landmarks.json', readdirSync(new URL('landmarks/', dir)).filter(f => f.endsWith('.glb')).length === list.length, 'files and list differ')
}
ok('all', total < 4 * 1024 * 1024, `total ${total}`)
console.log('total', (total / 1024).toFixed(0), 'KB'); if (bad.length) { console.error('FAILED\n' + bad.join('\n')); process.exit(1) } console.log('all checks passed')
