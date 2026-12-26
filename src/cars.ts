import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { load } from './data.ts'
import { CARS as CELL } from './cells.ts'
import { FRAME } from './shared/geo.ts'
import type { Tier } from './quality.ts'
import { CLOSED_ONLY, OVER } from './works.ts'

const PAINT = ['#eeeeec', '#b9bcbf', '#7e8388', '#24262a', '#5b2a2c', '#3b4a5e', '#a79a84', '#6c7f86'].map(c => new THREE.Color(c))

/** Cars parked along the curb: scenery on the mapped parking strips. Each square of the map is built the first time it comes into view. */
export class Cars {
  readonly group = new THREE.Group()
  private readonly cells: { x: number; z: number; rows?: Uint16Array; meshes?: THREE.InstancedMesh[] }[] = []
  private readonly shapes: { near: THREE.BufferGeometry; far: THREE.BufferGeometry }[] = []
  private readonly fade = { value: 0 }
  private readonly mat: THREE.MeshLambertMaterial
  constructor(night: { value: number }) {
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, ...CLOSED_ONLY, ...OVER })
    this.mat.onBeforeCompile = s => {
      s.uniforms.fade = this.fade; s.uniforms.night = night
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float _part;').replace('#include <color_vertex>', 'vColor = color; if (abs(_part - 1.0) < 0.5) vColor.rgb = instanceColor;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float fade, night;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= fade;')
    }
  }
  async load() {
    const loader = new GLTFLoader(), get = async (f: string) => { let g: THREE.BufferGeometry | undefined; (await loader.loadAsync(`/models/${f}.glb?v=${__DATA__}`)).scene.traverse(o => { if (o instanceof THREE.Mesh) g = o.geometry }); return g! }
    const [cells, a, b, c, d] = await Promise.all([load('cars'), get('car-hatch'), get('car-hatch-far'), get('car-tall'), get('car-tall-far')])
    this.shapes.push({ near: a, far: b }, { near: c, far: d }); this.cells.push(...cells)
  }
  /** One car, to get ready for the rest. */
  sample() { const m = new THREE.InstancedMesh(this.shapes[0].far, this.mat, 1); m.setColorAt(0, PAINT[0]); m.receiveShadow = true; return m }
  private build(d: Uint16Array) {
    const o = new THREE.Object3D(), rows = Array.from({ length: d.length / 4 }, (_, i) => 4 * i)
    return this.shapes.flatMap((shape, kind) => {
      const mine = rows.filter(i => d[i + 3] >> 3 === kind); if (!mine.length) return []
      const m = new THREE.InstancedMesh(shape.far, this.mat, mine.length)
      mine.forEach((i, n) => { o.position.set(FRAME.x0 + d[i] * 0.4, 0, FRAME.z0 + d[i + 1] * 0.4); o.rotation.y = -d[i + 2] / 65535 * Math.PI * 2; o.updateMatrix(); m.setMatrixAt(n, o.matrix); m.setColorAt(n, PAINT[d[i + 3] & 7]) })
      m.userData.kind = kind; m.renderOrder = 10.9; m.receiveShadow = true; m.matrixAutoUpdate = false; m.computeBoundingSphere(); this.group.add(m); return [m]
    })
  }
  update(target: { x: number; z: number }, dist: number, tier: Tier) {
    const most = tier.name === 'high' ? 1500 : tier.name === 'medium' ? 1000 : tier.name === 'phone' ? 620 : 420, reach = Math.min(most * 0.9, 260 + dist * 1.1)
    this.fade.value = 1 - THREE.MathUtils.smoothstep(dist, most * 0.72, most); this.group.visible = this.fade.value > 0.01
    if (!this.group.visible) return
    let built = 0
    for (const c of this.cells) {
      const d = Math.hypot(c.x - target.x, c.z - target.z), show = d < reach + CELL * 0.7
      if (show && c.rows && built < 1) { c.meshes = this.build(c.rows); c.rows = undefined; built++ }
      if (c.meshes) c.meshes.forEach(m => { m.visible = show; if (show) { const near = dist < tier.cars[0] && d < tier.cars[1]; m.geometry = this.shapes[m.userData.kind][near ? 'near' : 'far']; m.castShadow = near && tier.shadow > 0 } })
    }
  }
}
