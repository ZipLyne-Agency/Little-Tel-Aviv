import * as THREE from 'three'

const shapes = {
  box: new THREE.BoxGeometry(),
  tube: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  oval: new THREE.SphereGeometry(0.5, 10, 8),
  lamp: new THREE.BoxGeometry(),
}
const enamel = new THREE.MeshLambertMaterial()
// A floor of indirect light in the cars and underground, even at midnight.
enamel.onBeforeCompile = s => {
  s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = outgoingLight * 0.66 + diffuseColor.rgb * 0.39;\n#include <opaque_fragment>')
}
const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.65, 1.56, 1.43) })
type Shape = keyof typeof shapes
const up = new THREE.Vector3(0, 1, 0)

/** A handful of draw calls for a whole carriage or platform. Coordinates are metres, +X ahead, +Z right. */
export class Fittings {
  private readonly parts = new Map<Shape, [THREE.Matrix4, number][]>()
  private readonly pose = new THREE.Object3D()
  readonly base = new THREE.Matrix4()

  private add(shape: Shape, color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.pose.position.set(x, y, z)
    this.pose.scale.set(w, h, d)
    this.pose.updateMatrix()
    let list = this.parts.get(shape)
    if (!list) this.parts.set(shape, list = [])
    list.push([this.pose.matrix.clone().premultiply(this.base), color])
    this.pose.rotation.set(0, 0, 0)
  }
  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0, roll = 0) {
    this.pose.rotation.set(roll, 0, tilt)
    this.add('box', color, x, y, z, w, h, d)
  }
  lamp(color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.add('lamp', color, x, y, z, w, h, d)
  }
  oval(color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.add('oval', color, x, y, z, w, h, d)
  }
  rod(color: number, width: number, x: number, y: number, z: number, endX: number, endY: number, endZ: number) {
    const direction = new THREE.Vector3(endX - x, endY - y, endZ - z), length = direction.length()
    this.pose.quaternion.setFromUnitVectors(up, direction.normalize())
    this.add('tube', color, (x + endX) / 2, (y + endY) / 2, (z + endZ) / 2, width, length, width)
  }
  build(name: string) {
    const group = new THREE.Group(), tint = new THREE.Color()
    group.name = name
    for (const [shape, parts] of this.parts) {
      const mesh = new THREE.InstancedMesh(shapes[shape], shape === 'lamp' ? light : enamel, parts.length)
      parts.forEach(([matrix, color], i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, tint.setHex(color)) })
      mesh.renderOrder = 12.75
      group.add(mesh)
    }
    return group
  }
}

/** Low-poly figures. Local origin at the feet, facing +X. */
export function person(b: Fittings, i: number, seated = false) {
  const skin = [0xc7835c, 0xf2bb91, 0x925538, 0xe3a275][i % 4]
  const hair = [0x30282c, 0x5c372a, 0x201f25, 0xc59158, 0xaaa7a5][i % 5]
  const coat = [0x2b7584, 0xf1ae46, 0xb64f46, 0x435775, 0xf2e8cf, 0x69947d, 0x785179][i % 7]
  const jeans = i % 3 ? 0x253249 : 0x53525b, hip = seated ? 0.52 : 0.89
  b.oval(coat, 0, hip + 0.28, 0, 0.31, 0.66, 0.43)
  b.rod(skin, 0.12, 0, hip + 0.49, 0, 0, hip + 0.66, 0)
  b.oval(skin, 0.025, hip + 0.72, 0, 0.236, 0.285, 0.215)
  b.oval(hair, -0.009, hip + 0.788, 0, 0.265, 0.2, 0.235)
  if (i % 3 === 1) b.oval(hair, -0.11, hip + 0.67, 0, 0.12, 0.34, 0.21)
  else if (i % 3 === 2) b.oval(coat, -0.02, hip + 0.856, 0, 0.27, 0.1, 0.25)
  if (!seated && i % 2) b.oval(0x443b38, -0.16, hip + 0.27, 0, 0.2, 0.42, 0.31)
  for (const side of [-1, 1]) {
    const z = side * 0.094, foot = seated ? 0.34 : side * 0.055
    b.rod(jeans, 0.15, 0, hip, z, foot, 0.46, z)
    b.rod(jeans, 0.125, foot, 0.46, z, foot, 0.09, z)
    b.oval(0x242830, foot + 0.04, 0.068, z, 0.245, 0.132, 0.135)
    b.rod(coat, 0.12, 0, hip + 0.47, 1.7 * z, 0.045, hip + 0.2, 2.2 * z)
    const phone = seated || i % 2 === 0
    b.rod(skin, 0.083, 0.045, hip + 0.2, 2.2 * z, phone ? 0.26 : 0.09, hip + (phone ? 0.28 : -0.05), phone ? 0.55 * z : 2.2 * z)
    b.oval(0x342c2b, 0.131, hip + 0.734, 0.48 * z, 0.018, 0.018, 0.018)
    if (phone && side === 1) b.box(0x142438, 0.27, hip + 0.32, 0, 0.017, 0.135, 0.08, -0.35)
  }
}

/** Canvas is optional so model geometry can also be built and checked outside the browser. */
export function panel(width: number, height: number, pixels: number, rows: number) {
  const canvas = typeof document === 'undefined' ? undefined : document.createElement('canvas')
  if (canvas) { canvas.width = pixels; canvas.height = rows }
  const texture = canvas && new THREE.CanvasTexture(canvas)
  if (texture) { texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4 }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture ?? null, color: texture ? 0xffffff : 0x172435 }))
  mesh.renderOrder = 12.8
  return { mesh, ctx: canvas?.getContext('2d'), texture }
}
