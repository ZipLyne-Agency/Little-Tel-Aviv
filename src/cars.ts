import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FRAME } from './shared/geo.ts'
import type { Tier } from './quality.ts'
import { OVER } from './works.ts'

const CELL = 500, PAINT = ['#eeeeec', '#b9bcbf', '#7e8388', '#24262a', '#5b2a2c', '#3b4a5e', '#a79a84', '#6c7f86'].map(c => new THREE.Color(c))

/** Cars parked along the curb: scenery on the mapped parking strips. Each square of the map is built the first time it comes into view. */
export class Cars {
  readonly group = new THREE.Group()
  private readonly cells: { x: number; z: number; rows: number[]; meshes?: THREE.InstancedMesh[] }[] = []
  private readonly shapes: { near: THREE.BufferGeometry; far: THREE.BufferGeometry }[] = []
  private readonly fade = { value: 0 }
  private data = new Uint16Array(0)
  private readonly mat: THREE.MeshLambertMaterial
  constructor(night: { value: number }) {
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, ...OVER })
    this.mat.onBeforeCompile = s => {
      s.uniforms.fade = this.fade; s.uniforms.night = night
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float _part;').replace('#include <color_vertex>', 'vColor = color; if (abs(_part - 1.0) < 0.5) vColor.rgb = instanceColor;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float fade, night;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= fade;')
    }
  }
  async load() {
    const loader = new GLTFLoader(), get = async (f: string) => { let g: THREE.BufferGeometry | undefined; (await loader.loadAsync(`/models/${f}.glb?v=${__DATA__}`)).scene.traverse(o => { if (o instanceof THREE.Mesh) g = o.geometry }); return g! }
    const [data, a, b, c, d] = await Promise.all([fetch(`/data/cars.bin?v=${__DATA__}`).then(r => { if (!r.ok) throw new Error('cars'); return r.arrayBuffer() }), get('car-hatch'), get('car-hatch-far'), get('car-tall'), get('car-tall-far')])
    this.shapes.push({ near: a, far: b }, { near: c, far: d }); this.data = new Uint16Array(data)
    const by = new Map<string, number[]>()
    for (let i = 0; i < this.data.length; i += 4) { const k = `${Math.floor(this.data[i] * 0.4 / CELL)},${Math.floor(this.data[i + 1] * 0.4 / CELL)}`; let l = by.get(k); if (!l) by.set(k, l = []); l.push(i) }
    for (const [k, rows] of by) { const [i, j] = k.split(',').map(Number); this.cells.push({ x: FRAME.x0 + (i + 0.5) * CELL, z: FRAME.z0 + (j + 0.5) * CELL, rows }) }
  }
  private build(rows: number[]) {
    const o = new THREE.Object3D()
    return this.shapes.flatMap((shape, kind) => {
      const mine = rows.filter(i => this.data[i + 3] >> 3 === kind); if (!mine.length) return []
      const m = new THREE.InstancedMesh(shape.far, this.mat, mine.length)
      mine.forEach((i, n) => { o.position.set(FRAME.x0 + this.data[i] * 0.4, 0, FRAME.z0 + this.data[i + 1] * 0.4); o.rotation.y = -this.data[i + 2] / 65535 * Math.PI * 2; o.updateMatrix(); m.setMatrixAt(n, o.matrix); m.setColorAt(n, PAINT[this.data[i + 3] & 7]) })
      m.userData.kind = kind; m.renderOrder = 10.9; m.receiveShadow = true; m.computeBoundingSphere(); this.group.add(m); return [m]
    })
  }
  update(target: { x: number; z: number }, dist: number, tier: Tier) {
    const most = tier.name === 'high' ? 1500 : tier.name === 'medium' ? 1000 : 500, reach = Math.min(most * 0.9, 260 + dist * 1.1)
    this.fade.value = 1 - THREE.MathUtils.smoothstep(dist, most * 0.72, most); this.group.visible = this.fade.value > 0.01
    if (!this.group.visible) return
    let built = 0
    for (const c of this.cells) {
      const d = Math.hypot(c.x - target.x, c.z - target.z), show = d < reach + CELL * 0.7
      if (show && !c.meshes && built < 2) { c.meshes = this.build(c.rows); built++ }
      if (c.meshes) c.meshes.forEach(m => { m.visible = show; if (show) { const near = dist < 330 && d < 620; m.geometry = this.shapes[m.userData.kind][near ? 'near' : 'far']; m.castShadow = near && tier.shadow > 0 } })
    }
  }
}
