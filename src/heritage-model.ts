import * as THREE from 'three'
import earcut from 'earcut'
import { shown } from './height.ts'
import { footprints, type ExhibitionData } from './heritage-sites.ts'

type Shape = 'box' | 'leaf' | 'disc' | 'roof'
type Piece = { x: number; y: number; z: number; w: number; h: number; d: number; angle: number; color: number; year: number }

/** Each shape is one draw, even when the year changes. */
export class Miniatures {
  private parts = new Map<Shape, Piece[]>()
  put(shape: Shape, color: number, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0, year = 0) {
    let parts = this.parts.get(shape)
    if (!parts) this.parts.set(shape, parts = [])
    parts.push({ x, y, z, w, h, d, angle, color, year })
  }
  build(parent: THREE.Group) {
    const layers: { mesh: THREE.InstancedMesh; years: number[] }[] = []
    const pose = new THREE.Object3D(), tint = new THREE.Color()
    for (const [shape, parts] of this.parts) {
      const geometry = shape === 'box' ? new THREE.BoxGeometry() :
        shape === 'leaf' ? new THREE.IcosahedronGeometry(.5) :
        shape === 'roof' ? new THREE.ConeGeometry(.707, 1, 4).rotateY(Math.PI / 4) :
        new THREE.CylinderGeometry(.5, .5, 1, 64)
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), parts.length)
      parts.sort((a, b) => a.year - b.year)
      parts.forEach(({ x, y, z, w, h, d, angle, color }, i) => {
        pose.position.set(x, y, z)
        pose.scale.set(w, h, d)
        pose.rotation.y = angle
        pose.updateMatrix()
        mesh.setMatrixAt(i, pose.matrix)
        mesh.setColorAt(i, tint.setHex(color))
      })
      mesh.receiveShadow = true
      // Calculate once before reducing the draw count to the earliest epoch.
      mesh.computeBoundingSphere()
      parent.add(mesh)
      layers.push({ mesh, years: parts.map(p => p.year) })
    }
    this.parts.clear()
    return (year: number) => {
      for (const { mesh, years } of layers) {
        let lo = 0, hi = years.length
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (years[mid] <= year) lo = mid + 1
          else hi = mid
        }
        mesh.count = lo
      }
    }
  }
}

export function base(batch: Miniatures, half: number, round = false) {
  const s = round ? 'disc' : 'box'
  for (const [depth, thickness, width, color] of [
    [.083, .078, 1.94, 0x273b46], [.048, .012, 1.97, 0xe7ad59],
    [.024, .042, 2, 0x52696e], [.004, .008, 2, 0xddd5bc],
  ]) batch.put(s, color, 0, -depth * half, 0, width * half, thickness * half, width * half)
  // Brass graduations around the lip of the instrument.
  for (let i = 0; i < 120; i++) {
    const a = i * Math.PI / 60, r = .963 * half, major = i % 5 === 0
    const x = round ? Math.sin(a) * r : ((i % 30) / 15 - 1) * r
    const z = round ? Math.cos(a) * r : r
    const turn = round ? 0 : Math.floor(i / 30) * Math.PI / 2
    batch.put('box', major ? 0x95542e : 0xb79b72, Math.cos(turn) * x + Math.sin(turn) * z, half * .001,
      Math.cos(turn) * z - Math.sin(turn) * x, half * (major ? .009 : .004), half * .003, half * (major ? .05 : .022), round ? a : turn)
  }
}

/** Reuse uploaded ground tiles. Their CPU buffers may have been released,
 * so clip in the shader in block coordinates, before the turntable rotates. */
export function blockGround(parent: THREE.Group, shared: Set<THREE.BufferGeometry>, ground: THREE.Group, cx: number, cz: number, half: number) {
  const paints: Record<string, number> = { water: 0x509bad, sand: 0xf2d296, paving: 0xd2c6b4, site: 0xc1ad94,
    park: 0x92b17a, turf: 0x7fa372, court: 0xb67a5b, lot: 0xb7b4a9, ballast: 0x9c8e77, road: 0x858c8b, bed: 0x685e52 }
  for (const tile of ground.children) {
    if (!(tile instanceof THREE.Mesh) || !Object.hasOwn(paints, tile.userData.exhibitLayer)) continue
    const x = tile.position.x - cx, z = tile.position.z - cz
    const g = tile.geometry
    if (g.boundingSphere && Math.hypot(x, z) > g.boundingSphere.radius * tile.scale.x + half * Math.SQRT2) continue
    const mat = new THREE.MeshLambertMaterial({ color: paints[tile.userData.exhibitLayer], side: THREE.DoubleSide })
    mat.onBeforeCompile = s => {
      s.uniforms.block = { value: new THREE.Vector4(x, z, tile.scale.x, half * .927) }
      s.vertexShader = 'varying vec2 vCrop; uniform vec4 block;\n' + s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvCrop = (position.xz * block.z + block.xy) / block.w;')
      s.fragmentShader = 'varying vec2 vCrop;\n' + s.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\nif (max(abs(vCrop.x), abs(vCrop.y)) > 1.) discard;')
    }
    const m = new THREE.Mesh(g, mat)
    shared.add(g)
    m.position.set(x, .08 * tile.renderOrder, z)
    m.scale.copy(tile.scale)
    m.receiveShadow = true
    parent.add(m)
  }
}

/** True footprint extrusions, with individual rooftop details. Window courses
 * are procedural so that an entire city block shares one material and draw. */
export function blockBuildings(group: THREE.Group, batch: Miniatures, data: ExhibitionData, x: number, z: number, half: number) {
  const positions: number[] = [], colors: number[] = [], uv: number[] = []
  const tint = new THREE.Color()
  function vertex(x: number, y: number, z: number, u = 0, v = -1) {
    positions.push(x, y, z)
    colors.push(tint.r, tint.g, tint.b)
    uv.push(u, v)
  }
  footprints(data, x, z, half * .925, (ring, height, cx, cz, seed) => {
    const h = shown(height)
    tint.setHex([0xede5cf, 0xcdbda6, 0xf4ecdd, 0xd8d6cc, 0xdec5a6][seed % 5])
    const floors = Math.max(1, Math.round(height / 3.5))
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1]
      const w = Math.hypot(bx - ax, bz - az), bays = Math.round(w / 3.2)
      vertex(ax, 0, az, 0, 0); vertex(bx, 0, bz, bays, 0); vertex(ax, h, az, 0, floors)
      vertex(ax, h, az, 0, floors); vertex(bx, 0, bz, bays, 0); vertex(bx, h, bz, bays, floors)
      if (w > 10 && i === 0) {
        const side = (bx - ax) * (cz - az) > (bz - az) * (cx - ax) ? 1 : -1
        const u = (ax + bx) / 2 + side * 3 * (bz - az) / w, v = (az + bz) / 2 - side * 3 * (bx - ax) / w
        batch.put('box', 0x825840, u, 2, v, .55, 4, .55)
        batch.put('leaf', seed % 2 ? 0x799e61 : 0x507d65, u, 5, v, 5.5, 6.5, 5.5)
      }
    }
    tint.multiplyScalar(.87)
    for (const i of earcut(ring)) vertex(ring[i * 2], h, ring[i * 2 + 1])
    if (height > 7 && seed % 3) {
      batch.put('box', 0xefe6d0, cx, h + .85, cz, 3.4, 1.7, 2.5)
      batch.put('box', 0x42667a, cx, h + 1.8, cz, 3, .18, 2.1)
    }
  })
  if (!positions.length) return
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.computeVertexNormals()
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vBay;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBay = uv;')
    shader.fragmentShader = 'varying vec2 vBay;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 pane = abs(fract(vBay) - 0.5);
      if (vBay.y >= 0. && pane.x < .30 && pane.y < .27) diffuseColor.rgb = vec3(.12, .23, .27);
    `)
  }
  const houses = new THREE.Mesh(g, mat)
  houses.castShadow = houses.receiveShadow = true
  group.add(houses)
}
