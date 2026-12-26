import * as THREE from 'three'
import { cloth, cream, lemon, navy } from './coast-models.ts'
import { shore } from './coast-water.ts'

const skin = [0xac6848, 0xffbd8c, 0x78422f, 0xe69b67, 0xdf8a57]
const hair = [0x382725, 0x492e1d, 0x171d2c, 0x6a3720, 0xefa441]
const up = new THREE.Vector3(0,1,0), axis = new THREE.Vector3(), matrix = new THREE.Matrix4()
const pos = new THREE.Vector3(), size = new THREE.Vector3(), rot = new THREE.Quaternion(), ink = new THREE.Color()
const yaw = new THREE.Quaternion()
const wave = (t:number) => 4*t*(1-t)

/** One streamed instance buffer across all active beaches. The same rounded
 * primitive becomes a head, articulated limb, paddle, volleyball or board. */
export class Bathers {
  private readonly capacity = 4096
  readonly mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.5,0), new THREE.MeshLambertMaterial(), this.capacity)

  constructor() {
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10.45
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.setColorAt(0, ink)
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage)
  }

  private part(c:number, x:number, y:number, z:number, w:number, h:number, l:number, q?:THREE.Quaternion) {
    const i = this.mesh.count
    if (i >= this.capacity) return
    matrix.compose(pos.set(x,y,z),q ?? rot.identity(),size.set(w,h,l))
    this.mesh.setMatrixAt(i,matrix)
    this.mesh.setColorAt(i,ink.setHex(c))
    this.mesh.count++
  }

  private limb(c:number, x:number, y:number, z:number, a:number, b:number, d:number, width = .15) {
    axis.set(a-x,b-y,d-z)
    const length = axis.length()
    this.part(c,(x+a)/2,(y+b)/2,(z+d)/2,width,length*1.14+.05,width,rot.setFromUnitVectors(up,axis.normalize()))
  }

  private head(id:number, x:number, y:number, z:number) {
    this.part(skin[id%5],x,y,z,.34,.4,.35)
    this.part(hair[id%5],x,y+.115,z,.37,.257,.38)
  }

  private player(id:number, x:number, z:number, sign:number, hit:number, volley:boolean) {
    const c = skin[id%5], y = volley ? .46*hit : .085*hit
    this.part(0xbda98c,x,.02,z,.97,.027,.57)
    this.part(cloth[id%7],x,y+1.23,z,.59,.76,.36)
    this.part(navy,x,y+.9,z,.55,.39,.41)
    this.head(id,x,y+1.722,z+.087*sign)
    for (const s of [-1,1]) {
      const foot = z+.26*s*sign, knee = z+.22*sign+.11*s*sign
      this.limb(c,x+.125*s,y+.83,z,x+.21*s,y+.47,knee,.215)
      this.limb(c,x+.21*s,y+.47,knee,x+.27*s,y+.08,foot,.164)
      const hand = z + sign*(.28+.3*hit)
      const hy = y + (volley ? 1.15+.72*hit : 1.07+.26*hit)
      this.limb(c,x+s*.219,y+1.45,z,x+s*.33,y+1.15+.38*hit,z+sign*.19)
      this.limb(c,x+s*.33,y+1.15+.38*hit,z+sign*.19,x+s*.21,hy,hand)
      if (!volley && s===1) {
        this.limb(0x865c36,x+.21,hy,hand,x+.21,hy+.19,hand+.084*sign,.062)
        this.part(0xe3a761,x+.21,hy+.29,hand+.084*sign,.35,.395,.072)
      }
    }
  }

  private game(x:number,z:number,t:number,id:number,volley:boolean) {
    const phase = t / (volley ? 1.79 : .73), cycle = Math.floor(phase), f = phase-cycle
    const dir = cycle%2 ? -1 : 1, reach = volley ? 4.8 : 3.6
    for (const s of [-1,1]) {
      const beat = s===dir ? f : 1-f
      const hit = Math.max(0,1-beat*(volley ? 3.6 : 4.1)) ** 2
      this.player(id+(s===1 ? 1 : 0),x,z-s*reach,s,hit,volley)
      if (volley) this.player(id+(s===1 ? 2 : 3),x+2.6*s,z-s*2.3,s,.27*(1-hit),true)
    }
    const height = volley ? 2.39 + 2.65*wave(f) : 1.708+.56*wave(f)
    const radius = volley ? .354 : .157
    this.part(volley ? lemon : navy,x+(volley ? 0 : .21),height,z+dir*(2*f-1)*(reach-.66),radius,radius,radius)
  }

  private walk(id:number,z:number,d:number,t:number) {
    const x = shore(z)+d, c = skin[id%5], stride = Math.sin(t*5.7), y = .06*stride*stride
    this.part(0xc0ac93,x,.019,z,.82,.03,.57)
    this.part(cloth[id%7],x,1.21+y,z,.52,.72,.35)
    this.part(navy,x,.87+y,z,.51,.37,.39)
    this.head(id,x,1.7+y,z)
    for (const s of [-1,1]) {
      const swing = s*stride
      this.limb(c,x+s*.124,.84+y,z,x+s*.145,.1+Math.max(0,swing)*.1,z+.354*swing,.2)
      this.limb(c,x+s*.201,1.45+y,z,x+s*.33,.84+y,z-.35*swing)
    }
  }

  private crawl(id:number,center:number,d:number,t:number) {
    // Small loops keep the recovering arm and bubbles on the correct side
    // of the swimmer when they turn back toward the swimming area.
    const turn = t*.26, z = center+4*Math.sin(turn), x = shore(z)-d-1.6*Math.cos(turn)
    const y = .16+.067*Math.sin(t*2), c = skin[id%5]
    const angle = Math.atan2(.4*Math.sin(turn),Math.cos(turn)), dx = Math.sin(angle), dz = Math.cos(angle)
    yaw.setFromAxisAngle(up,angle)
    this.head(id,x,y+.047,z)
    this.part(cloth[id%7],x-.47*dx,y-.094,z-.47*dz,.5,.31,.83,yaw)
    for (const s of [-1,1]) {
      const a = t*3.3+s*Math.PI/2, h = Math.sin(a), reach = Math.cos(a)
      const ex = x+s*.34*dz+dx*(.29*reach-.22), ez = z-s*.34*dx+dz*(.29*reach-.22)
      this.limb(c,x+s*.193*dz-.22*dx,y,z-s*.193*dx-.22*dz,ex,y+.35*h,ez)
      this.limb(c,ex,y+.35*h,ez,ex+dx*.35*reach,y+.41*h-.18,ez+dz*.35*reach)
      this.part(cream,x+.39*s*dz-.88*dx,.035,z-.39*s*dx-.88*dz,.146,.074,.56,yaw)
    }
  }

  private ride(id:number,center:number,t:number) {
    const a = t*.184, z = center+Math.sin(a)*13, x = shore(z)-21-6*Math.cos(a)
    const y = .23+.1*Math.sin(t*2.5), c = skin[id%5]
    const angle = Math.atan2(6*Math.sin(a),13*Math.cos(a)), dx = Math.sin(angle), dz = Math.cos(angle)
    yaw.setFromAxisAngle(up,angle)
    this.part(cloth[id%7],x,y,z,.91,.25,3.45,yaw)
    this.part(cream,x,y+.089,z,.15,.112,3.16,yaw)
    this.part(navy,x,y+.85,z,.51,.45,.44)
    this.part(0x1a6f86,x+.105,y+1.17,z,.57,.69,.37)
    this.head(id,x+.16,y+1.65,z)
    for (const s of [-1,1]) {
      this.limb(c,x,y+.78,z,x+.2,y+.52,z+.32*s,.22)
      this.limb(c,x+.2,y+.52,z+.32*s,x+.42*s*dx,y+.13,z+.42*s*dz,.17)
      this.limb(c,x+.15,y+1.36,z,x+.13+.31*s,y+1.17+.19*s*Math.sin(t*2),z+.63*s)
      this.part(cream,x+.38*s*dz-.81*dx,.056,z-.38*s*dx-.81*dz,.17,.107,1.48,yaw)
    }
  }

  private sunbather(id:number,x:number,z:number,t:number) {
    const c=skin[id%5], lean=.035*Math.sin(t*1.6)
    this.part(cloth[id%7],x,.042,z,1.28,.072,2.55)
    this.part(c,x,.19,z,.54,.3,.94)
    this.part(cloth[(id+2)%7],x,.21,z+.24,.58,.32,.39)
    this.head(id,x,.28+lean,z-.64)
    for(const s of [-1,1]){
      this.limb(c,x+s*.14,.21,z+.34,x+s*.17,.16,z+.97,.2)
      this.limb(c,x+s*.23,.26,z-.32,x+s*.4,.15,z+.17,.14)
    }
  }

  beach(z:number,id:number,wide:boolean,t:number,low:boolean) {
    const time = t+id*3.41
    this.game(shore(z+7)+12,z+7,time,id,false)
    if (wide) this.game(shore(z)+44,z,time+1,id+2,true)
    this.ride(id,z-18,time)
    // Loose groups on both sides of the game leave the playing area clear.
    for(let i=0;i<(low?12:20);i++){
      const at=z+(i%2?1:-1)*(9.8+Math.floor(i/2)*2.33)
      const x=shore(at)+9+(i*7%5)*1.16
      this.sunbather(id+i,x,at,time+i)
      if(i%3===0)this.walk(id+i+4,at+1.6*Math.sin(time*.36+i),3.4,time*.6+i)
    }
    for (let i=0;i<(low ? 4 : 8);i++) {
      const a = time+i*8.78
      this.crawl(id+i,z-25+i*7,5.7+i%3*3.9,a)
      this.walk(id+i,z-32+i*9+9*Math.sin(a*.154),5.6+i%3*1.08,a)
    }
  }

  upload() {
    const m = this.mesh
    m.visible = m.count > 0
    if (!m.visible) return
    for (const a of [m.instanceMatrix,m.instanceColor!]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0,m.count*a.itemSize)
      a.needsUpdate = true
    }
  }
}
