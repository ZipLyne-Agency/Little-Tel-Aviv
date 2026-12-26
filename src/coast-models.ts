import * as THREE from 'three'
import { release } from './release.ts'

export const cream = 0xfff5db, coral = 0xef4936, navy = 0x194960, lemon = 0xffbf21
export const cloth = [coral, 0x008f93, lemon, 0x3682cc, 0xf4815b, 0xf6dfaf, 0xdb476a]
const timber = 0xb7784a, glass = 0x285567
type Point = [number, number, number]
const ink = new THREE.Color(), up = new THREE.Vector3(0, 1, 0)

// One indexed mesh per beach or boat, including the fine trim. Facets have
// independent normals so the painted panels stay sharp even at street level.
export class Model {
  private xyz: number[] = []
  private rgb: number[] = []
  private index: number[] = []

  face(color: number, ...points: Point[]) {
    const start = this.xyz.length / 3
    ink.setHex(color)
    for (const p of points) {
      this.xyz.push(...p)
      this.rgb.push(Math.round(255 * ink.r), Math.round(255 * ink.g), Math.round(255 * ink.b))
    }
    this.index.push(start, start + 1, start + 2)
    if (points.length === 4) this.index.push(start, start + 2, start + 3)
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, l: number, q?: THREE.Quaternion) {
    const corner = (i: number, j: number, k: number): Point => {
      const v = new THREE.Vector3(i * w / 2, j * h / 2, k * l / 2)
      if (q) v.applyQuaternion(q)
      return [v.x + x, v.y + y, v.z + z]
    }
    const a = corner(-1,-1,-1), b = corner(1,-1,-1), c = corner(1,-1,1), d = corner(-1,-1,1)
    const e = corner(-1,1,-1), f = corner(1,1,-1), g = corner(1,1,1), k = corner(-1,1,1)
    this.face(color, a,b,c,d)
    this.face(color, e,k,g,f)
    this.face(color, a,e,f,b)
    this.face(color, b,f,g,c)
    this.face(color, c,g,k,d)
    this.face(color, d,k,e,a)
  }

  spar(color: number, a: Point, b: Point, width: number, depth = width) {
    const axis = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a))
    const length = axis.length()
    this.box(color, (a[0]+b[0])/2, (a[1]+b[1])/2, (a[2]+b[2])/2, width, length, depth,
      new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()))
  }

  build(mat: THREE.Material) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('color', new THREE.Uint8BufferAttribute(this.rgb, 3, true))
    g.setIndex(this.index)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    const mesh = new THREE.Mesh(release(g), mat)
    mesh.renderOrder = 10.4
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
}

export function parasol(m: Model, x: number, z: number, color: number, r: number, angle: number, chair: boolean) {
  const h = 1.94 + .17 * r
  m.box(timber, x, h/2, z, .068, h + .24, .068)
  const rim = (i: number, radius: number, y: number): Point => {
    const a = angle + i * Math.PI / 5
    return [x + r*radius*Math.cos(a), h+y, z + r*radius*Math.sin(a)]
  }
  for (let i = 0; i < 10; i++) {
    const c = i % 2 ? cream : color
    const a = rim(i, .57, -.14), b = rim(i+1, .57, -.14), p = rim(i, 1, -.48), q = rim(i+1, 1, -.48)
    m.face(c, [x,h+.08,z], b, a)
    m.face(c, a,b,q,p)
    m.face(c, p,q,rim(i+.5, .97, -.66))
    // Contact shade remains visible on phones without a shadow map.
    m.face(0xcabb9f, [x,.014,z], rim(i,.91,.014-h), rim(i+1,.91,.014-h))
  }
  const yaw = new THREE.Quaternion().setFromAxisAngle(up, angle)
  const place = (dx: number, dz: number) => [x + dx*Math.cos(angle) + dz*Math.sin(angle), z - dx*Math.sin(angle) + dz*Math.cos(angle)]
  for (const side of [-1,1]) {
    const [cx,cz] = place(-.41, side*.77)
    const y = chair ? .28 : .046
    m.box(side === 1 ? color : cream, cx,y,cz,1.93,.045,.69,yaw)
    const [bx,bz] = place(-1.13, side*.77)
    m.box(side === 1 ? cream : color, bx,y+.03,bz,.11,.018,.69,yaw)
    if (chair) {
      for (const dx of [-1,.21]) {
        const [fx,fz] = place(dx,side*.77)
        m.box(timber,fx,.14,fz,.075,.28,.64,yaw)
      }
      const [sx,sz] = place(.29,side*.77)
      m.box(cream,sx,.51,sz,.72,.075,.71,yaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),.69)))
    }
  }
}

export function palm(m: Model, x: number, z: number, height: number, turn: number) {
  const cx = x + 1.16*Math.cos(turn), cz = z + 1.16*Math.sin(turn)
  const onTrunk = (k: number): Point => [x+(cx-x)*k*k, k*height, z+(cz-z)*k*k]
  for (let i=0; i<8; i++) m.spar(i%2 ? 0x976443 : 0xbd8751, onTrunk(i/8), onTrunk((i+1)/8), .39-i*.022)
  for (let i=0; i<14; i++) {
    const a = turn + i*2.4, tier = i%3, len = (3.35-.62*tier)*height/7
    const leaf = (u: number, v: number, drop = 0): Point => [
      cx + len*u*Math.cos(a) - v*Math.sin(a),
      height + (3.2 + tier*.93)*u - 4.18*u*u - drop,
      cz + len*u*Math.sin(a) + v*Math.cos(a),
    ]
    const shade = [0x387b57,0x61963e,0x96b83d][tier]
    for (const sign of [-1,1]) {
      for (let j=0; j<4; j++) {
        const t = j/4, w = (.18+.32*Math.sin(t*Math.PI))*sign
        m.face(shade, leaf(t,0), leaf(t+.25,0), leaf(t+.31,w*.55,.2), leaf(t+.15,w,.16))
      }
    }
  }
}

export function tower(m: Model, x: number, z: number) {
  const box = (c:number, dx:number, y:number, dz:number, w:number, h:number, l:number) => m.box(c,x+dx,y,z+dz,w,h,l)
  for (const s of [-1,1]) {
    for (const k of [-1,1]) m.spar(timber,[x+2.19*s,0,z+2.41*k],[x+1.73*s,2.65,z+2.12*k],.29)
    m.spar(0x98603d,[x-2.15,.1,z+2.4*s],[x+1.73,2.6,z+2.15*s],.18)
    m.spar(0x98603d,[x+2.15,.1,z+2.4*s],[x-1.73,2.6,z+2.15*s],.18)
    for (const dx of [-2.84,-1.28,1.36,2.46]) box(cream,dx,3.2,s*2.91,.085,1.08,.085)
    for (const y of [3.21,3.75]) box(cream,-.2,y,s*2.91,5.45,.089,.089)
    m.spar(cream,[x+2.37,3.64,z+.83*s],[x+6.2,.97,z+.83*s],.1)
    for (const i of [0,4,9]) box(cream,2.59+i*.38,3.04-i*.267,.83*s,.1,1.11,.1)
  }
  for (let i=0;i<10;i++) box(timber,2.59+i*.38,2.54-i*.267,0,.4,.18,1.75)
  box(timber,-.2,2.63,0,5.68,.31,6.12)
  box(cream,.43,3.33,0,3.62,1.12,4.36)
  box(coral,.43,3.78,0,3.69,.29,4.44)
  box(glass,.43,4.55,0,3.58,1.27,4.26)
  for (const dz of [-2.15,-.75,.75,2.15]) box(cream,-1.38,4.54,dz,.12,1.3,.11)
  box(cream,.2,5.24,0,5.64,.22,5.68)
  box(coral,.2,5.43,0,5.82,.22,5.84)
  for (const y of [3.22,3.75]) box(cream,-2.84,y,0,.08,.09,5.86)
  for (const dz of [-1,1]) box(cream,-2.84,3.24,dz,.09,1,.09)
  // A rescue buoy, ladder, radio mast and a swallowtail flag.
  for (let i=0;i<12;i++) {
    const at = (k: number): Point => [x-2.97,3.36+.4*Math.cos(k*Math.PI/6),z+.4*Math.sin(k*Math.PI/6)]
    m.spar(i%3 ? coral : cream,at(i),at(i+1),.15)
  }
  box(navy,-1.89,7.21,1.74,.088,3.56,.088)
  m.face(coral,[x-1.89,8.94,z+1.74],[x-.17,8.64,z+2.22],[x-.73,8.38,z+1.98],[x-1.89,8.08,z+1.74])
  m.face(coral,[x-1.89,8.08,z+1.74],[x-.73,8.38,z+1.98],[x-.11,7.93,z+2.22])
  box(cream,1,6.21,-1.8,.07,1.47,.07)
  box(navy,1,6.85,-1.8,.09,.08,1)
}

export function court(m: Model, x: number, z: number) {
  for (const s of [-1,1]) {
    m.box(navy,x+s*4,.048,z,.085,.03,16)
    m.box(navy,x,.048,z+s*8,8,.03,.085)
    m.box(lemon,x+s*4.41,1.42,z,.14,2.84,.14)
    m.box(coral,x+s*4.41,.69,z,.28,1.38,.28)
  }
  for (const y of [1.44,2.45]) m.box(cream,x,y,z,8.82,.086,.06)
  for (let i=-15;i<=15;i++) m.box(navy,x+i*.28,1.95,z,.023,1,.023)
  for (let i=1;i<4;i++) m.box(navy,x,1.44+i*.25,z,8.8,.024,.024)
}

// Bow points down local -Z. Broad quarters narrow to a raised stem, and
// the two curved sails belly out on the same side of the rig.
export function yacht(color: number) {
  const m = new Model()
  const ribs = [[-5.3,.02,1.18],[-3.1,1.27,.95],[-.5,1.65,.9],[2.45,1.58,.93],[4.34,1.23,1.04]]
  for (let i=1;i<ribs.length;i++) {
    const [z,w,h] = ribs[i-1], [zz,ww,hh] = ribs[i]
    m.face(0xf5d9aa,[-w,h,z],[w,h,z],[ww,hh,zz],[-ww,hh,zz])
    for (const s of [-1,1]) {
      m.face(cream,[s*w,h,z],[s*ww,hh,zz],[s*ww*.9,.34,zz],[s*w*.9,.34,z])
      m.face(color,[s*w*.9,.34,z],[s*ww*.9,.34,zz],[s*ww*.67,-.15,zz],[s*w*.67,-.15,z])
    }
  }
  m.face(cream,[-1.23,1.04,4.34],[1.23,1.04,4.34],[.85,0,4.34],[-.85,0,4.34])
  m.box(cream,0,1.22,.09,2.18,.62,3.94)
  m.box(navy,0,1.52,.09,2.21,.29,3.41)
  m.box(cream,0,1.7,.09,2.37,.13,3.64)
  m.box(navy,0,7.1,-.65,.1,12.32,.1)
  m.spar(navy,[0,2.43,-.65],[1.5,2.54,4.12],.105)
  m.face(color,[0,13.22,-.65],[0,12.61,-.65],[.36,12.76,.71])
  for (const side of [-1,1]) {
    const sail = (u:number,v:number): Point => {
      const reach = (1-v)*u
      return [.1 + reach*(side>0 ? 1.5 : .35) + Math.sin(Math.PI*u)*(1-v)*.94,
        (side>0 ? 2.57 : 1.54) + v*10 + reach*.27, -.65 + side*(.14 + 4.57*reach)]
    }
    for (let j=0;j<8;j++) {
      const c = j === 5 || (side>0 && j===1) ? color : cream
      for (let k=0;k<5;k++) {
        const u=k/5, v=j/8
        if (j===7) m.face(c,sail(u,v),sail(u+.2,v),sail(0,1))
        else m.face(c,sail(u,v),sail(u+.2,v),sail(u+.2,v+.125),sail(u,v+.125))
      }
    }
  }
  return m
}
