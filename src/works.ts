import * as THREE from 'three'

interface Meta { size: number; layers: Record<'pit' | 'glass' | 'deck' | 'lid', number[][]> }
/** Draws over what is there while staying in the opaque pass, so the painter's order holds. */
export const OVER = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const

// In the order scripts/bake_streets.py numbers them: day color, night color, own light after dark.
const KINDS: [day: string, night: string, glow: number][] = [
  ['#8b8987', '#5b6070', 0], // asphalt
  ['#c3beb5', '#7a8090', 0], // concrete wall
  ['#a59d90', '#676c79', 0], // corridor bed
  ['#7fa3b8', '#3f5872', 0], // river
  ['#d8d4cc', '#a39a8a', 0.4], // tunnel wall
  ['#5a5b60', '#4c4a48', 0.3], // tunnel floor
  ['#e9b21c', '#d1a63c', 0.3], // yellow line, glass rim
  ['#dedad2', '#8d94a5', 0], // parapet
  ['#6a6763', '#23252d', 0.5], // tunnel mouth, in its own shade
  ['#8d867c', '#5b6070', 0], // railway bed
  ['#8b8987', '#5b6070', 0], // glass street
  ['#d5d2cb', '#737a88', 0], // glass sidewalk
  ['#e4e1da', '#cdbb9a', 0.4], // platform
]

/** Marks the parts of the picture where the street is cut open over the tunnel, and what stays closed there. */
const CUT = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp } as const
export const CLOSED_ONLY = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc } as const
const OPEN_ONLY = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc } as const

/** Everything built above or below street level: bridges, cuttings, the tunnel, stations. */
export class Works {
  readonly group = new THREE.Group()
  private readonly night: { value: number }
  private readonly tiles: { x: number; z: number; mesh: THREE.Mesh; layer: string }[] = []
  private readonly half: number
  constructor(meta: Meta, buf: ArrayBuffer, night: { value: number }) {
    this.night = night; this.half = meta.size
    const lid = new THREE.MeshBasicMaterial({ colorWrite: false, depthFunc: THREE.AlwaysDepth, side: THREE.DoubleSide, ...CLOSED_ONLY })
    // The shadow comes from the underside, so the road on top does not shade itself.
    const deck = this.solid(true); deck.shadowSide = THREE.BackSide
    for (const [layer, order, mat] of [['lid', 8.4, lid], ['pit', 8.5, this.solid(false)], ['deck', 10.4, deck], ['glass', 8.8, this.roof()], ['glass', 12.5, this.glass()]] as const) for (const [ox, oz, n, count, at] of meta.layers[layer]) {
      const g = new THREE.BufferGeometry(), wide = layer === 'lid', bytes = n * 8
      if (wide) { const f = new Float32Array(buf.slice(at, at + bytes)), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[3 * i] = f[2 * i]; p[3 * i + 2] = f[2 * i + 1] } g.setAttribute('position', new THREE.BufferAttribute(p, 3)) }
      else { const b = new THREE.InterleavedBuffer(new Int16Array(buf.slice(at, at + bytes)), 4); g.setAttribute('position', new THREE.InterleavedBufferAttribute(b, 3, 0)); g.setAttribute('kind', new THREE.InterleavedBufferAttribute(b, 1, 3)) }
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf.slice(at + bytes, at + bytes + count * 4)), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), wide ? 1e5 : meta.size * 15)
      const m = new THREE.Mesh(g, mat); m.renderOrder = order; m.position.set(ox, 0, oz); if (!wide) m.scale.setScalar(0.05)
      m.frustumCulled = !wide; m.receiveShadow = !wide; m.castShadow = layer === 'deck'; m.updateMatrixWorld(); m.matrixAutoUpdate = false
      this.group.add(m); if (!wide) this.tiles.push({ x: ox, z: oz, mesh: m, layer })
    }
    // Beyond the mapped area the ground is whole.
    const far = 80000, [x0, z0, x1, z1] = (() => { const p = (this.group.children[0] as THREE.Mesh).geometry; p.computeBoundingBox(); const b = p.boundingBox!; return [b.min.x, b.min.z, b.max.x, b.max.z] })()
    for (const [a, b, c, d] of [[-far, -far, far, z0], [-far, z1, far, far], [-far, z0, x0, z1], [x1, z0, far, z1]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(c - a, d - b).rotateX(-Math.PI / 2).translate((a + c) / 2, 0, (b + d) / 2), lid); m.renderOrder = 8.4; m.frustumCulled = false; this.group.add(m) }
  }

  update(target: { x: number; z: number }, dist: number) {
    for (const t of this.tiles) t.mesh.visible = Math.hypot(t.x - target.x, t.z - target.z) < dist * 2.4 + this.half * 1.6 && (t.layer === 'deck' || dist < 14000)
  }

  private palette = { day: { value: KINDS.map(k => new THREE.Color(k[0])) }, dark: { value: KINDS.map(k => new THREE.Color(k[1])) }, glow: { value: KINDS.map(k => k[2]) } }
  private colored(m: THREE.MeshLambertMaterial, extra: string, more = '') {
    // Each variant is its own shader, though they share this code.
    m.customProgramCacheKey = () => extra + more
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.palette, { night: this.night })
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind; varying float vKind; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = kind; vP = (modelMatrix * vec4(position, 1.0)).xyz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 day[${KINDS.length}], dark[${KINDS.length}]; uniform float glow[${KINDS.length}]; uniform float night; varying float vKind; varying vec3 vP;`)
        .replace('#include <color_fragment>', `#include <color_fragment>\nint K = int(vKind + 0.5); diffuseColor.rgb = mix(day[K], dark[K], night);${extra}`)
        // Land, water and streets are smooth, so no facet shows; walls and kerbs keep their edges.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (K == 0 || K == 2 || K == 3 || K == 9 || K == 10 || K == 11) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);')
        .replace('#include <opaque_fragment>', `// Tunnel and platforms are lit from inside, so they read by day and glow at night.
outgoingLight = mix(outgoingLight, diffuseColor.rgb * mix(0.8, 1.05, night), glow[K]);${more}\n#include <opaque_fragment>`)
    }
    return m
  }
  private solid(deck: boolean) {
    return this.colored(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true }), deck ? '' : `
// Of the tunnel only the far wall shows, so nothing stands between the eye and the train.
if ((K == 4 || K == 8) && !gl_FrontFacing) discard;
// Walls darken towards their foot.
if (K == 1 || K == 4) diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(-8.0, 0.0, vP.y));
if (K == 8) diffuseColor.rgb *= mix(0.45, 1.0, smoothstep(-6.0, 0.0, vP.y));`)
  }
  /** The street over the tunnel, a road like any other wherever it is not cut open. */
  private roof() { return this.colored(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true, ...CLOSED_ONLY }), '\nif (K == 6) discard;') }
  /** Where it is cut open, a pane of glass lies in its place, so what drives over it has something to stand on. */
  private glass() {
    return this.colored(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true, depthWrite: false, ...OVER, ...OPEN_ONLY }), `
diffuseColor.rgb = K == 6 ? mix(vec3(0.97), vec3(0.75, 0.80, 0.9), night) : mix(vec3(0.80, 0.86, 0.90), vec3(0.42, 0.48, 0.58), night); diffuseColor.a = K == 6 ? 0.9 : 0.14;`)
  }
}

export interface Hole { line: { sample(s: number, out: { x: number; y: number; z: number; a: number }): unknown; length: number }; from: number; to: number; left: number; right: number }
/** Cuts the street open over a stretch of tunnel. What is marked is the outline of the whole box down to the track, so from any side the train in it is in full view. */
export class Holes {
  readonly group = new THREE.Group()
  private readonly pos = new THREE.BufferAttribute(new Float32Array(3 * 24000), 3).setUsage(THREE.DynamicDrawUsage)
  private readonly mark: THREE.Mesh
  private readonly spans: THREE.Mesh
  private readonly span = new THREE.BufferAttribute(new Float32Array(18 * 400), 3).setUsage(THREE.DynamicDrawUsage)
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.pos)
    this.mark = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...CUT })); this.mark.renderOrder = 8.3; this.mark.frustumCulled = false; this.group.add(this.mark)
    const h = new THREE.BufferGeometry(); h.setAttribute('position', this.span)
    this.spans = new THREE.Mesh(h, new THREE.MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...CUT, stencilRef: 0 })); this.spans.renderOrder = 8.35; this.spans.frustumCulled = false; this.group.add(this.spans)
  }
  /** `over` holds two points on the axle line of each bus: the street stays whole under it, so it never seems to hang over the track. */
  update(holes: Iterable<Hole>, over: Iterable<number[]>) {
    const a = this.pos.array as Float32Array, p = { x: 0, y: 0, z: 0, a: 0 }; let n = 0
    const quad = (...v: number[][]) => { if (n + 18 > a.length) return; for (const i of [0, 1, 2, 0, 2, 3]) { a[n++] = v[i][0]; a[n++] = v[i][1]; a[n++] = v[i][2] } }
    for (const h of holes) {
      const from = Math.max(0, h.from), to = Math.min(h.line.length, h.to), N = Math.max(1, Math.ceil((to - from) / 7)); let was: number[][] | undefined
      for (let i = 0; i <= N; i++) {
        h.line.sample(from + (to - from) * i / N, p)
        // Where the track is close to the street it lies in an open ramp already.
        if (p.y > -3.6) { if (was) quad(was[0], was[1], was[2], was[3]); was = undefined; continue }
        const rx = -Math.sin(p.a), rz = Math.cos(p.a), y = p.y - 0.15, L = [p.x - rx * h.left, p.z - rz * h.left], R = [p.x + rx * h.right, p.z + rz * h.right], now = [[L[0], 0, L[1]], [R[0], 0, R[1]], [R[0], y, R[1]], [L[0], y, L[1]]]
        if (!was) quad(now[0], now[1], now[2], now[3]); else for (let k = 0; k < 4; k++) quad(was[k], was[(k + 1) % 4], now[(k + 1) % 4], now[k])
        was = now
      }
      if (was) quad(was[0], was[1], was[2], was[3])
    }
    this.mark.geometry.setDrawRange(0, n / 3); this.mark.visible = n > 0; this.pos.clearUpdateRanges(); this.pos.addUpdateRange(0, n); this.pos.needsUpdate = true
    const b = this.span.array as Float32Array; let m = 0
    if (n) for (const v of over) {
      if (m + 18 > b.length) break
      const dx = v[0] - v[3], dz = v[2] - v[5], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, e = 3.2, w = 2.6, c = [[v[0] + ux * e, v[2] + uz * e], [v[3] - ux * e, v[5] - uz * e]]
      for (const [i, k] of [[0, w], [0, -w], [1, -w], [0, w], [1, -w], [1, w]]) { b[m++] = c[i][0] - uz * k; b[m++] = 0; b[m++] = c[i][1] + ux * k }
    }
    this.spans.geometry.setDrawRange(0, m / 3); this.spans.visible = m > 0; this.span.clearUpdateRanges(); this.span.addUpdateRange(0, m); this.span.needsUpdate = true
  }
}

/** Lane lines, crossings, stop lines and railway rails, in squares of 1.5 km. */
export class Paint {
  readonly group = new THREE.Group()
  private readonly cells: { x: number; z: number; mesh: THREE.Mesh; steel: boolean }[] = []
  constructor(f: Float32Array, night: { value: number }) {
    const size = 1500, cells = new Map<string, { layer: number; steel: boolean; pos: number[]; run: number[]; idx: number[]; x: number; z: number }>()
    for (let i = 0; i < f.length;) {
      const layer = f[i], kind = f[i + 1], half = f[i + 2] / 2, n = f[i + 3], at = i + 4; i = at + n * 3
      const steel = kind === 5 || kind === 7, lift = layer ? 0.04 : 0
      let s = 0, px = 0, pz = 0
      for (let j = 0; j < n; j++) {
        const x = f[at + 3 * j], y = f[at + 3 * j + 1], z = f[at + 3 * j + 2], a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1)
        // Mitered, so a line keeps its width round a bend.
        const ux = x - f[at + 3 * a], uz = z - f[at + 3 * a + 2], vx = f[at + 3 * b] - x, vz = f[at + 3 * b + 2] - z, lu = Math.hypot(ux, uz) || 1, lv = Math.hypot(vx, vz) || 1
        let mx = ux / lu + vx / lv, mz = uz / lu + vz / lv; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l
        const w = half / Math.max(0.6, lu > 1e-6 && j ? (mx * ux + mz * uz) / lu : 1), nx = -mz * w, nz = mx * w
        const cx = Math.floor(f[at] / size), cz = Math.floor(f[at + 2] / size), k = `${layer},${steel},${cx},${cz}`
        let c = cells.get(k); if (!c) cells.set(k, c = { layer, steel, pos: [], run: [], idx: [], x: (cx + 0.5) * size, z: (cz + 0.5) * size })
        if (j) s += Math.hypot(x - px, z - pz)
        px = x; pz = z
        const v = c.pos.length / 3; c.pos.push(x + nx, y + lift, z + nz, x - nx, y + lift, z - nz); c.run.push(s, kind, half, s, kind, -half)
        if (j) c.idx.push(v - 2, v - 1, v, v - 1, v + 1, v)
      }
    }
    const mats = [0, 1, 2].map(layer => { const deep = layer > 0; return new THREE.ShaderMaterial({
      uniforms: { night }, ...(layer === 1 ? CLOSED_ONLY : {}), depthTest: deep, depthWrite: false, side: THREE.DoubleSide, ...OVER, polygonOffset: deep, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'attribute vec3 run; varying vec3 v; void main(){ v = run; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float night; varying vec3 v;
float bars(float s, float per, float on){ float px = max(fwidth(s) / per, 1e-4), f = abs(fract(s / per) - 0.5) * 2.0; return mix(1.0 - smoothstep(on - px, on + px, f), on, smoothstep(0.35, 1.0, px)); }
void main(){
  int k = int(v.y + 0.5); vec3 c = mix(vec3(0.93, 0.92, 0.90), vec3(0.74, 0.77, 0.84), night); float a = 0.9;
  if (k == 0) a *= bars(v.x, 9.0, 0.34);
  else if (k == 6) a *= bars(v.x, 6.0, 0.5) * 0.8;
  else if (k == 2) c = mix(vec3(0.93, 0.68, 0.10), vec3(0.72, 0.56, 0.20), night);
  else if (k == 3) a *= bars(v.x, 1.0, 0.5);
  else if (k == 5 || k == 7) {
    float x = abs(v.z), px = max(fwidth(v.z), 1e-4), ps = max(fwidth(v.x), 1e-4);
    c = mix(vec3(0.36, 0.345, 0.33), vec3(0.17, 0.18, 0.21), night); a = 0.0;
    float tie = (k == 7 ? 0.0 : 1.0) * step(x, 1.3) * bars(v.x, 0.65, 0.42) * (1.0 - smoothstep(0.25, 0.6, ps)); a = tie * 0.9;
    float rail = 1.0 - smoothstep(0.045, 0.045 + px * 1.2, abs(x - 0.7175)); c = mix(c, mix(vec3(0.62, 0.63, 0.65), vec3(0.42, 0.45, 0.52), night), rail); a = max(a, rail * (1.0 - smoothstep(0.25, 0.9, px)));
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(c, a);
}`,
    }) })
    for (const c of cells.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3)); g.setAttribute('run', new THREE.Float32BufferAttribute(c.run, 3)); g.setIndex(c.idx)
      const mesh = new THREE.Mesh(g, mats[c.layer]); mesh.renderOrder = c.layer === 0 ? 7.6 : c.layer === 1 ? 12.6 : 10.6; mesh.visible = false
      this.cells.push({ x: c.x, z: c.z, mesh, steel: c.steel }); this.group.add(mesh)
    }
  }
  update(target: { x: number; z: number }, dist: number) { for (const c of this.cells) c.mesh.visible = dist < (c.steel ? 1500 : 1000) && Math.hypot(c.x - target.x, c.z - target.z) < 1700 + dist } 
}
