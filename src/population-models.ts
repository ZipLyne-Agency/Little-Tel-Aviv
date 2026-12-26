import * as THREE from 'three'
import type { Spot } from './shared/geo.ts'

const ink = 0x202634, rubber = 0x242329, chrome = 0xcdced6, ivory = 0xfff5dd
const shirts = [0xf46953,0x2669a3,0xf4b43f,0x35ad98,0x9d82bc,0xd94f7b,0xf1ebdb,0x243957,0x89bbcf,0xb54b36,0x92ad55]
const skins = [0xe5a874,0xae6b47,0xf4c59d,0x87523b,0xd08e63]
const hair = [0x37251d,0x29212a,0x4e372d,0xb77542,0x231b17,0xaca39c]
const paint = [0xf2ede6,0xe1e4e8,0x637888,0x30425a,0x9aafad,0xd04435,0x3b424e,0xe6e3d9,0x458e9c,0xaba2a1]
const jacket = [0x263149,0x38495c,0x3e6779,0x65584d,0x2c2e37]
const colors = new Map<number, THREE.Color>()
const matrix = new THREE.Matrix4()

/** A raked windshield and a narrower roof, without a mesh per car. */
function windows() {
  const g = new THREE.BoxGeometry(), p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) if (p.getY(i)>0) {
    p.setX(i,p.getX(i)*.78-.032)
    p.setZ(i,p.getZ(i)*.9)
  }
  g.computeVertexNormals()
  return g
}

class Batch {
  mesh: THREE.InstancedMesh
  constructor(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, count: number) {
    const mesh = this.mesh = new THREE.InstancedMesh(geometry, material, count)
    mesh.setColorAt(0, new THREE.Color())
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage)
    mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 11.4
    mesh.matrixAutoUpdate = false; mesh.receiveShadow = material instanceof THREE.MeshLambertMaterial
    group.add(mesh)
  }
  add(tint: number) {
    const m = this.mesh
    if (m.count === m.instanceMatrix.count) return
    let c = colors.get(tint)
    if (!c) { c = new THREE.Color(tint); colors.set(tint, c) }
    m.setMatrixAt(m.count, matrix); m.setColorAt(m.count++, c)
  }
  flush() {
    const m = this.mesh
    m.visible = !!m.count
    if (m.visible) for (const a of [m.instanceMatrix, m.instanceColor!]) {
      a.clearUpdateRanges(); a.addUpdateRange(0,m.count*a.itemSize); a.needsUpdate = true
    }
  }
}

export type Travel = 'walk' | 'bike' | 'scooter' | 'car' | 'taxi'
/** All models point down local +X. A part's only articulation is in its local XY plane. */
export class Miniatures {
  readonly group = new THREE.Group()
  private solid = new THREE.MeshLambertMaterial()
  private box = new Batch(this.group, new THREE.BoxGeometry(), this.solid, 11000)
  private glass = new Batch(this.group,windows(),new THREE.MeshPhongMaterial({specular:0x687a85,shininess:26}),300)
  private round = new Batch(this.group, new THREE.IcosahedronGeometry(.5, 0), this.solid, 2000)
  private tire = new Batch(this.group, new THREE.CylinderGeometry(.5,.5,1,12).rotateX(Math.PI/2), this.solid, 1500)
  private hoop = new Batch(this.group, new THREE.TorusGeometry(.46,.04,4,14), this.solid, 260)
  private canopy = new Batch(this.group, new THREE.ConeGeometry(.5,1,10,1,false), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 420)
  private glow = new Batch(this.group, new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({toneMapped:false}), 2100)
  private shadow = new Batch(this.group, new THREE.CircleGeometry(.5,12).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({ transparent:true,opacity:.23,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1 }), 1000)
  private batches = [this.box,this.glass,this.round,this.tire,this.hoop,this.canopy,this.glow,this.shadow]
  private x = 0; private y = 0; private z = 0; private c = 1; private s = 0
  begin() { for (const batch of this.batches) batch.mesh.count = 0 }
  end() { for (const batch of this.batches) batch.flush() }
  private place(p: Spot) {
    this.x = p.x; this.y = p.y + .045; this.z = p.z; this.c = Math.cos(p.a); this.s = Math.sin(p.a)
  }
  private part(b: Batch, color: number, x: number,y: number,z: number,w: number,h: number,d: number,a = 0) {
    const c = this.c, s = this.s, u = Math.cos(a), v = Math.sin(a)
    matrix.set(c*u*w,-c*v*h,-s*d,this.x+c*x-s*z, v*w,u*h,0,this.y+y, s*u*w,-s*v*h,c*d,this.z+s*x+c*z, 0,0,0,1)
    b.add(color)
  }
  private rod(color:number,x:number,y:number,u:number,v:number,z:number,w:number) {
    this.part(this.box,color,(x+u)/2,(y+v)/2,z,w,Math.hypot(u-x,v-y)+.015,w,Math.atan2(x-u,v-y))
  }
  signal(p: Spot, half: number, phase: number, green: number, period: number, detailed: boolean) {
    this.place(p)
    for (const sign of [-1,1]) {
      const x = sign * (half + 1.05), z = sign * 1.92
      this.part(this.box,ink,x,1.18,z,.098,2.36,.098)
      this.part(this.box,ink,x,2.48,z,.38,.99,.31)
      const on = phase < green ? 0 : phase > period-3 ? 1 : 2
      for (let i = 0; i < 3; i++) if (detailed || i === on) {
        this.part(i === on ? this.glow : this.box, i !== on ? 0x343739 : i === 0 ? 0xff3227 : i === 1 ? 0xffaf16 : 0x30ff83,
          x,2.77-i*.29,z+sign*.164,.21,.21,.035)
      }
      if (detailed) {
        this.part(this.box,ink,x,1.65,z,.28,.44,.28)
        this.part(this.glow,phase > 1 && phase < green-1 ? 0x35ff92 : 0xff4030,x-sign*.15,1.69,z,.03,.2,.14)
      }
    }
  }
  car(p:Spot, id:number, taxi:boolean, near:boolean, night:number, braking:boolean) {
    this.place(p)
    const color = taxi ? 0xfffbef : paint[id%paint.length], tall = id%3 === 0, h = tall ? .84 : .7
    this.part(this.shadow,0x181425,0,.012,0,4.85,1,2.34)
    this.part(this.box,color,0,.32+h*.5,0,4.18,h,1.78)
    this.part(this.glass,0x334a5c,-.17,h+.54,0,2.72,.49,1.63)
    this.part(this.box,color,-.26,h+.81,0,2.17,.1,1.51)
    if (taxi) this.part(this.glow,0xffbb23,-.08,h+.96,0,.34,.21,.72)
    for (const sign of [-1,1]) {
      if (near || night > .25 || braking) {
        this.part(this.glow,night > .25 ? 0xfff7d9 : 0xcad9e3,2.098,h+.04,sign*.6,.045,.17,.46)
        this.part(this.glow,braking ? 0xff321a : 0xb72326,-2.098,h+.03,sign*.61,.045,.19,.44)
      }
      if (!near) continue
      for (const axle of [-1.34,1.34]) {
        this.part(this.tire,rubber,axle,.36,sign*.825,.72,.72,.23)
        this.part(this.tire,chrome,axle,.36,sign*.95,.4,.4,.035)
        this.part(this.tire,ink,axle,.36,sign*.972,.16,.16,.02)
      }
      this.part(this.box,color,-.25,h+.55,sign*.775,.105,.51,.093)
      this.part(this.box,color,1,h+.55,sign*.77,.1,.64,.086,.66)
      this.part(this.box,color,-1.42,h+.55,sign*.77,.125,.56,.086,-.42)
      this.part(this.box,color,.91,h+.39,sign*.94,.22,.12,.2)
      this.part(this.box,ink,0,.36,sign*.884,2,.09,.025)
      this.part(this.box,chrome,-.08,h+.17,sign*.895,.18,.04,.026)
      this.part(this.box,chrome,-1.04,h+.17,sign*.895,.18,.04,.026)
      this.part(this.box,0xffc737,sign*2.107,.55,0,.03,.14,.47)
      if (taxi) this.part(this.box,0x30323a,0,h+.13,sign*.894,1.99,.1,.018)
    }
    if (near) {
      this.part(this.box,ink,2.102,.66,0,.027,.19,.93)
      this.part(this.box,chrome,2.118,.72,0,.012,.025,.89)
      this.part(this.box,0xbb2626,-1.26,h+.79,0,.025,.054,.49)
    }
  }
  dog(p:Spot,step:number,id:number){
    this.place(p)
    const coat=id%2?0xc88c57:0xede3cf
    this.rod(ink,.1,.93,1.29,.39,.32,.017)
    this.part(this.round,coat,1.08,.34,.34,.76,.34,.32)
    this.part(this.round,coat,1.42,.51,.34,.34,.32,.3)
    this.part(this.round,ink,1.59,.49,.34,.11,.08,.1)
    this.rod(coat,.79,.4,.65,.57+.07*Math.sin(step*2),.34,.08)
    this.part(this.box,0xc52733,1.28,.43,.34,.06,.22,.28)
    for(const s of [-1,1]){
      this.part(this.round,0x583522,1.36,.52,.34+s*.13,.15,.21,.087)
      for(const leg of [-1,1]){
        const x=1.08+leg*.21
        this.rod(coat,x,.31,x+s*leg*.109*Math.sin(step),.045,.34+s*.095,.085)
      }
    }
  }
  human(p:Spot, id:number, mode:Travel, step:number, moving:boolean, near:boolean, rain:number, wind:number) {
    this.place(p)
    const bike = mode === 'bike', scooter = mode === 'scooter', riding = bike || scooter
    const shirt = shirts[id%shirts.length], skin = skins[(id>>3)%skins.length], pants = jacket[(id>>5)%jacket.length]
    const cover = !riding && rain > .06 + (id%13)*.047
    const swing = moving ? Math.sin(step) : 0, bob = riding ? 0 : Math.abs(swing)*.052
    const hip = (bike ? .94 : scooter ? 1 : .84) + bob, lean = bike ? .26 : scooter ? .08 : .03
    this.part(this.shadow,ink,0,.012,0,riding ? 1.99 : .88,1,.66)
    this.part(this.box,shirt,lean*.5,hip+.27,0,.32,.6,.44,-lean*1.6)
    this.part(this.round,skin,lean,hip+.758,0,.37,.46,.39)
    this.part(this.round,riding ? (id%2 ? ivory : shirt) : hair[(id>>4)%hair.length],lean-.038,hip+.89,0,.43,.31,.45)
    if (near) {
      this.part(this.box,skin,lean*.87,hip+.56,0,.15,.16,.16)
      for (const sign of [-1,1]) this.part(this.box,ink,lean+.156,hip+.78,sign*.075,.028,.039,.035)
      if (id%4 === 0 || riding) this.part(this.box,riding ? ivory : shirt,lean+.16,hip+.88,0,.24,.045,.35)
      if (id%5 === 1 && !riding) this.part(this.round,hair[(id>>4)%hair.length],lean-.207,hip+.68,0,.19,.45,.3,.17)
      if (id%3 === 1 || riding) {
        this.part(this.box,riding ? 0x32a891 : pants,-.19,hip+.32,0,.2,.43,.36,-lean)
        this.part(this.box,ivory,-.294,hip+.32,0,.014,.045,.29)
      }
    }
    if (cover) {
      const angle = Math.min(.28,wind*.018)
      this.part(this.canopy,shirts[(id+5)%shirts.length],.12,hip+1.25,.08,1.43,.36,1.43,angle)
      this.part(this.box,ink,.13,hip+.85,.08,.026,.96,.026)
      this.part(this.round,ink,.12,hip+1.44,.08,.08,.09,.08)
    }
    for (const side of [-1,1]) {
      const k = swing*side, forward = bike ? .08 + .16*k : scooter ? side*.19 : .3*k
      const lift = bike ? .37 + (moving ? Math.cos(step)*side*.16 : 0) : scooter ? .17 : .09 + (moving ? Math.max(0,side*Math.cos(step))*.14 : 0)
      const z = side*(riding ? .16 : .105)
      if (near || bike) {
        const knee = forward*.54 + (bike ? .24 : .055 + (lift-.09)*.6)
        this.rod(pants,0,hip,knee,(lift+hip)/2,z,.155)
        this.rod(pants,knee,(lift+hip)/2,forward,lift,z,.128)
        this.part(this.box,ivory,forward+.05,lift-.022,z,.24,.115,.151)
      } else this.rod(pants,0,hip,forward,lift,z,.15)
      const reach = riding ? .54 : cover && side > 0 ? .15 : -.22*k+.048, hand = riding ? 1.2 : cover && side > 0 ? hip+.39 : hip-.075
      if (near) {
        const elbow = reach*.4-.04
        this.rod(shirt,lean*.8,hip+.47,elbow,hip+.19,side*.264,.138)
        this.rod(skin,elbow,hip+.19,reach,hand,side*.264,.104)
        this.part(this.round,skin,reach,hand,side*.264,.14,.16,.136)
        if (!riding && id%5 === 0 && side < 0) this.part(this.box,0xc99c69,reach,hand-.22,-.31,.32,.36,.16)
      }
    }
    if (!riding) return
    const r = bike ? .33 : .135, axle = bike ? .59 : .5
    for (const x of [-axle,axle]) {
      this.part(bike ? this.hoop : this.tire,rubber,x,r,0,2*r,2*r,bike ? .97 : .1)
      if (near && bike) for (let j = 0; j < 3; j++) this.part(this.box,chrome,x,r,0,.59,.014,.014,step*1.5+j*Math.PI/3)
    }
    this.rod(shirt,.5,r,.54,1.2,0,.068)
    this.part(this.box,ink,.54,1.2,0,.06,.06,.59)
    this.part(this.glow,ivory,.58,1.16,0,.06,.085,.089)
    if (bike) {
      this.rod(shirt,-axle,r,0,.86,0,.062); this.rod(shirt,-axle,r,.1,.36,0,.062)
      this.rod(shirt,.1,.36,.5,.85,0,.062); this.rod(shirt,.1,.36,0,.88,0,.062)
      this.rod(shirt,0,.8,.5,.85,0,.062)
      this.part(this.box,ink,0,.89,0,.31,.08,.2)
    } else this.part(this.box,ink,0,.098,0,1.04,.09,.27)
  }
}
