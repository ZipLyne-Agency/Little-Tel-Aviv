import * as THREE from 'three'
import { RED } from './vehicles.ts'
import { CLOSED_ONLY, finish, OVER } from './works.ts'

/** A strip along a line. `off` is the miter to its left edge, `run` the distance along and which side. */
function strip(points: Float32Array, at: Float32Array, h?: Float32Array) {
  const n = at.length, pos = new Float32Array(n * 6), off = new Float32Array(n * 4), run = new Float32Array(n * 4), idx: number[] = []
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dir = (p: number, q: number) => { const x = points[2 * q] - points[2 * p], z = points[2 * q + 1] - points[2 * p + 1], l = Math.hypot(x, z) || 1; return [x / l, z / l] }
    const [ax, az] = a === i ? dir(i, b) : dir(a, i), [bx, bz] = b === i ? dir(a, i) : dir(i, b)
    let mx = ax + bx, mz = az + bz; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l
    const k = 1 / Math.max(0.55, mx * ax + mz * az)
    for (const [j, side] of [[0, 1], [1, -1]]) { pos.set([points[2 * i], h?.[i] ?? 0, points[2 * i + 1]], (i * 2 + j) * 3); off.set([-mz * k * side, mx * k * side], (i * 2 + j) * 2); run.set([at[i], side], (i * 2 + j) * 2) }
    if (i) { const v = i * 2; idx.push(v - 2, v - 1, v, v - 1, v + 1, v) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('off', new THREE.BufferAttribute(off, 2)); g.setAttribute('run', new THREE.BufferAttribute(run, 2)); g.setIndex(idx)
  return g
}
const vertex = (height: string) => `attribute vec2 off; attribute vec2 run; uniform float width; varying vec2 vRun; void main(){ vRun = run; gl_Position = projectionMatrix * viewMatrix * vec4(position.x + off.x * width * 0.5, ${height}, position.z + off.y * width * 0.5, 1.0); }`

/** A bus route painted along its streets, a few pixels wide: on the road itself, bridges included, and over everything from far away. */
export class Ribbon {
  readonly group = new THREE.Group()
  private readonly u = { width: { value: 10 }, color: { value: new THREE.Color() }, top: { value: 0 } }
  constructor(points: Float32Array, at: Float32Array, h: Float32Array, color: string) {
    this.u.color.value.set(color)
    const g = strip(points, at, h)
    for (const over of [false, true]) {
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        uniforms: this.u, depthTest: !over, depthWrite: false, side: THREE.DoubleSide, ...OVER, polygonOffset: !over, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: vertex(over ? '0.0' : 'position.y + 0.07'),
        fragmentShader: finish(`uniform vec3 color; uniform float top; varying vec2 vRun; void main(){ float a = ${over ? 'top * 0.95' : '1.0 - top'}; if (a < 0.01) discard; gl_FragColor = vec4(color, a * 0.92); }`),
      }))
      m.frustumCulled = false; m.renderOrder = over ? 10.6 : 12.55; this.group.add(m)
    }
  }
  update(mpp: number, px: number) { this.u.width.value = Math.max(1.5, px * mpp); this.u.top.value = THREE.MathUtils.smoothstep(mpp, 1.1, 2.2) }
  dispose() { this.group.removeFromParent(); for (const m of this.group.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }
}

/** On the diagram, the line and its trains are compared with buildings as if they stood this high, so only what is taller hides them. */
export const LIFT = { value: 10 }
export const lifted = (at: string) => `{ vec4 r = projectionMatrix * viewMatrix * vec4(${at} + vec3(0.0, lift, 0.0), 1.0); gl_Position.z = r.z / r.w * gl_Position.w; }`

/** The Red Line from afar: one bold line down the middle of its two tracks. Houses and bridges never cut it; towers in front of it do. Up close the real tracks take its place. */
export class Track {
  readonly mesh: THREE.Mesh
  private readonly u = { width: { value: 10 }, night: { value: 0 }, top: { value: 0 }, dim: { value: 1 }, red: { value: new THREE.Color(RED) } }
  constructor(points: Float32Array, at: Float32Array, h: Float32Array, night: { value: number }) {
    this.u.night = night
    const g = strip(points, at); g.setAttribute('deep', new THREE.BufferAttribute(new Float32Array(h.length * 2).map((_, i) => h[i >> 1] < -4.2 ? 1 : 0), 1))
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...this.u, lift: LIFT }, depthWrite: false, side: THREE.DoubleSide, ...OVER,
      vertexShader: vertex('0.0').replace('uniform float width;', 'uniform float width, lift; attribute float deep; varying float vDeep;').replace(/ }$/, ` vDeep = deep; ${lifted('vec3(position.x + off.x * width * 0.5, 0.0, position.z + off.y * width * 0.5)')} }`),
      fragmentShader: finish(`uniform float width, night, top, dim; uniform vec3 red; varying vec2 vRun; varying float vDeep;
void main(){
  float x = abs(vRun.y) * width * 0.5, px = max(fwidth(vRun.y * width * 0.5), 1e-4), e = (width * 0.5 - x) / px;
  vec3 c = mix(red, vec3(mix(1.0, 0.86, night)), 1.0 - smoothstep(1.3, 2.3, e));
  // Underground the line is hollow, with a dashed core.
  float dash = abs(fract(vRun.x / (width * 2.6)) - 0.5) * 2.0, pd = fwidth(vRun.x / (width * 2.6)) * 2.0; c = mix(c, vec3(mix(1.0, 0.86, night)), step(0.5, vDeep) * smoothstep(0.42 - pd, 0.42 + pd, dash) * smoothstep(0.62, 0.5, abs(vRun.y)) * 0.88);
  gl_FragColor = vec4(c, top * dim * smoothstep(0.0, 1.0, e));
}`),
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10.5
  }
  update(mpp: number, dim: number) {
    this.u.width.value = Math.max(6, THREE.MathUtils.lerp(11, 6.5, THREE.MathUtils.smoothstep(mpp, 1, 8)) * mpp); this.u.dim.value = dim
    LIFT.value = 10 + 12 * THREE.MathUtils.smoothstep(mpp, 2, 5); this.u.top.value = FAR(mpp); this.mesh.visible = this.u.top.value > 0.01
  }
}
/** Where the line runs in its tunnel: a thin dashed line on the street above it. */
export class Buried {
  readonly mesh: THREE.Mesh
  private readonly u = { width: { value: 1 }, a: { value: 0 }, red: { value: new THREE.Color(RED) } }
  constructor(points: Float32Array, at: Float32Array, h: Float32Array) {
    this.mesh = new THREE.Mesh(strip(points, at, h), new THREE.ShaderMaterial({
      uniforms: this.u, depthWrite: false, side: THREE.DoubleSide, ...OVER, ...CLOSED_ONLY, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: vertex('0.03').replace('varying vec2 vRun;', 'varying vec2 vRun; varying float vH;').replace('vRun = run;', 'vRun = run; vH = position.y;'),
      fragmentShader: finish(`uniform float a; uniform vec3 red; varying vec2 vRun; varying float vH;
void main(){
  float px = max(fwidth(vRun.y), 1e-4), s = abs(fract(vRun.x / 12.0) - 0.5) * 2.0, ps = fwidth(vRun.x / 12.0) * 2.0;
  gl_FragColor = vec4(red, a * (1.0 - smoothstep(1.0 - px, 1.0, abs(vRun.y))) * (1.0 - smoothstep(0.55 - ps, 0.55 + ps, s)) * (1.0 - smoothstep(-4.6, -4.3, vH)));
}`),
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 8.86
  }
  update(mpp: number) { this.u.width.value = Math.max(0.7, 2.6 * mpp); this.u.a.value = 0.85 * (1 - FAR(mpp)); this.mesh.visible = this.u.a.value > 0.01 }
}
/** 0 while streets, tracks and tunnels are drawn as built, 1 once the map has turned into a diagram. */
export const FAR = (mpp: number) => THREE.MathUtils.smoothstep(mpp, 0.7, 1.0)
/** How far heights have flattened for that diagram. Trains in the tunnel come up to street level with it. */
export const CLOSED = (mpp: number) => THREE.MathUtils.smoothstep(mpp, 0.66, 0.9)
