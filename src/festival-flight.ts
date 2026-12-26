import * as THREE from 'three'
import type { WorldFrame } from './world.ts'
import { inFrame } from './shared/geo.ts'

export interface Flight { x:number; y:number; z:number; a:number; speed:number; call:string }
const { sin, cos, atan2 } = Math
const clamp = THREE.MathUtils.clamp
const delta = (a:number) => atan2(sin(a), cos(a))

/** Body axes are forward, up, starboard. Bake the livery and details into one vertex-colored mesh. */
function airliner() {
  const xyz:number[] = [], rgb:number[] = [], normals:number[] = []
  function part(g:THREE.BufferGeometry, paint:number, x=0, y=0, z=0) {
    g.translate(x,y,z)
    const c = new THREE.Color(paint), p = g.attributes.position, n = g.attributes.normal
    for (let i=0; i<(g.index?.count ?? p.count); i++) {
      const j = g.index?.getX(i) ?? i
      xyz.push(p.getX(j),p.getY(j),p.getZ(j))
      normals.push(n.getX(j),n.getY(j),n.getZ(j))
      rgb.push(c.r,c.g,c.b)
    }
    g.dispose()
  }
  const pearl=0xfaf9ef, blue=0x114296, navy=0x132845, silver=0xb7c6d4, sky=0x47c4ed
  function hull(profile:number[][], paint:number, x=0,y=0,z=0) {
    part(new THREE.LatheGeometry(profile.map(([d,r])=>new THREE.Vector2(r,d)),24).rotateZ(-Math.PI/2),paint,x,y,z)
  }
  function foil(path:number[][], paint:number, thickness:number, vertical=false) {
    const shape=new THREE.Shape(path.map(([x,v])=>new THREE.Vector2(x,v)))
    const g=new THREE.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false}).translate(0,0,-thickness/2)
    if (!vertical) g.rotateX(Math.PI/2)
    return { g, paint }
  }
  hull([[-19,0],[-18,.52],[-15,1.05],[-11,1.79],[-9,1.96],[12,1.96],[14,1.87],[15.4,1.55],[16.5,1.06],[17.25,.48],[17.4,0]],pearl)
  for (const [profile,color] of [
    [[[-10,1.2],[-14.1,7.8],[-16.9,7.8],[-16.3,.6]],blue],
    [[[-11.5,3.4],[-12.15,4.5],[-16.65,5.7],[-16.56,4.9]],sky],
    [[[-12.45,5],[-12.9,5.7],[-16.78,6.8],[-16.72,6.25]],pearl],
  ] as [number[][],number][]) {
    const {g,paint}=foil(profile,color,color===blue?.28:.31,true)
    part(g,paint)
  }
  for (const s of [-1,1]) {
    function wing(profile:number[][], paint:number, y:number, thick:number) {
      const piece=foil(profile.map(([x,z])=>[x,z*s]),paint,thick)
      part(piece.g.rotateX(-s*.065),paint,0,y)
    }
    wing([[4,1],[.9,8],[-5.5,17.4],[-7,17.4],[-4.5,7],[-5.5,1]],silver,-.62,.34)
    wing([[-4.1,2],[-3.8,7],[-6.35,16],[-5.9,16],[-3,7],[-3.3,2]],pearl,-.43,.06)
    wing([[-11.4,1],[-16.5,6.9],[-18,6.9],[-16.5,.6]],silver,.42,.21)
    part(foil([[-5.4,.45],[-6.8,2.6],[-7.3,2.6],[-7,.45]],blue,.15,true).g,blue,0,0,s*17.35)
    part(new THREE.BoxGeometry(3.1,1.1,.36),silver,1.7,-.86,s*5.9)
    hull([[-2.4,.61],[-1,.98],[.9,1.08],[1.5,1.02],[1.56,.88]],blue,2.3,-1.9,s*5.9)
    hull([[1.4,1.05],[1.62,1.01],[1.66,.88],[1.4,.85]],silver,2.3,-1.9,s*5.9)
    hull([[-2.45,0],[-2.45,.62],[-2,.69]],navy,2.3,-1.9,s*5.9)
    hull([[1.44,.88],[1.44,0]],navy,2.3,-1.9,s*5.9)
    part(new THREE.SphereGeometry(.24,8,6),silver,3.8,-1.9,s*5.9)
    for(let i=0;i<16;i++) {
      const a=i*Math.PI/8
      part(new THREE.BoxGeometry(.035,.6,.06).rotateX(a+.2),0x56677d,3.77,-1.9+.52*cos(a),s*5.9+.52*sin(a))
    }
    part(new THREE.BoxGeometry(21,.19,.06),blue,1.2,-.25,s*1.94)
    for(let i=0;i<32;i++) {
      const x=11.7-i*.66
      if(i===15 || i===16) continue
      part(new THREE.SphereGeometry(1,8,5).scale(.16,.225,.085),navy,x,.43,s*1.9)
    }
    for(const x of [-8.8,1.5,12.45]) {
      part(new THREE.BoxGeometry(.83,1.55,.08),silver,x,.14,s*1.91)
      part(new THREE.BoxGeometry(.62,1.34,.09),pearl,x,.14,s*1.92)
      part(new THREE.BoxGeometry(.26,.36,.1),navy,x,.45,s*1.93)
    }
    part(new THREE.SphereGeometry(1,12,8).scale(1.22,.45,.51).rotateY(s*.42),navy,15.1,.72,s*1.08)
  }
  part(new THREE.SphereGeometry(1,16,8).scale(.59,.45,1.15),navy,16,.76,0)
  const g=new THREE.BufferGeometry()
  for(const [name,values] of Object.entries({position:xyz,color:rgb,normal:normals})) g.setAttribute(name,new THREE.Float32BufferAttribute(values,3))
  return g
}

function demoAt(time:number) {
  // Constant ground speed around a wide coastal turn, with a gentle climb and descent.
  const r=4100, speed=112, a=.015+time*speed/r
  return {x:-2350+r*sin(a),z:3080-r*cos(a),y:470-145*sin(a),a,speed,call:'DEMO'}
}

type Track = { report:Flight; pose:Flight; age:number; bank:number; pitch:number }
const fresh = (report:Flight):Track => ({report,pose:{...report},age:0,bank:0,pitch:0})
export class AirTraffic {
  readonly group=new THREE.Group()
  private tracks:Track[]=[]
  private fallback=fresh(demoAt(0))
  private clock=0
  private models:THREE.Group[]=[]
  private geometry?:THREE.BufferGeometry
  private paint=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.42,metalness:.12,side:THREE.DoubleSide})
  private bulb=new THREE.SphereGeometry(1,8,6)
  private lamps=[0xff263f,0x19ff98,0xfff6dc,0xff3522].map(color=>new THREE.MeshBasicMaterial({color,toneMapped:false}))
  get demo(){return this.tracks.length===0}
  plane(){return {...(this.tracks[0]??this.fallback).pose}}
  flights(input:Flight[]) {
    const prior=new Map(this.tracks.map(t=>[t.report.call,t]))
    const next:Track[]=[]
    const calls=new Set<string>()
    for(const f of input) {
      if(typeof f?.call!=='string' || !f.call.trim() || calls.has(f.call) || ![f.x,f.y,f.z,f.a,f.speed].every(Number.isFinite)
        || f.speed<0 || f.y<0 || !inFrame(f.x,f.z)) continue
      calls.add(f.call)
      const report={...f}, t=prior.get(f.call)
      if(t && Math.hypot(t.pose.x-f.x,t.pose.z-f.z,t.pose.y-f.y)<1500) {
        t.age=0; t.report=report; next.push(t)
      } else next.push(fresh(report))
      if(next.length===16) break
    }
    // Keep the followed jet stable across unordered surveillance snapshots.
    const pinned=next.findIndex(t=>t.report.call===this.tracks[0]?.report.call)
    if(pinned>0) next.unshift(...next.splice(pinned,1))
    this.tracks=next
  }
  private model() {
    const model=new THREE.Group()
    model.add(new THREE.Mesh(this.geometry??=airliner(),this.paint))
    for(const [x,y,z,color,r] of [[-7,2.6,-17.35,0,.24],[-7,2.6,17.35,1,.24],[2,-.18,-7,2,.27],[2,-.18,7,2,.27],[0,2,0,3,.29],[-18.9,0,0,2,.28]]) {
      const m=new THREE.Mesh(this.bulb,this.lamps[color])
      m.position.set(x,y,z); m.scale.setScalar(r); model.add(m)
    }
    model.rotation.order='YZX'
    for(const m of model.children) m.renderOrder=13
    this.models.push(model); this.group.add(model)
    return model
  }
  update(f:WorldFrame,follow:boolean) {
    const dt=Math.max(0,f.dt)
    // Never leave a jet hovering, or follow a stale extrapolation out of the mapped city.
    if(dt>0 && this.tracks.length) this.tracks=this.tracks.filter(t=>t.age+dt<=45 && inFrame(t.pose.x,t.pose.z))
    if(this.demo && follow) {
      this.clock+=dt
      this.fallback.pose=demoAt(this.clock)
      this.fallback.bank=-Math.atan(112**2/(4100*9.81))
      this.fallback.pitch=.035-145/4100*cos(this.fallback.pose.a)
    }
    const active=this.demo ? (follow?[this.fallback]:[]) : this.tracks
    this.group.visible=!!active.length
    for(let i=0;i<this.models.length;i++) this.models[i].visible=i<active.length
    for(const [i,t] of active.entries()) {
      const p=t.pose, r=t.report
      if(!this.demo && dt>0) {
        const age=t.age
        t.age=age+dt
        const blend=1-Math.exp(-dt/1.6), da=delta(r.a-p.a)*blend
        p.a+=da
        p.speed+=(r.speed-p.speed)*blend
        const travel=(t.age-age)*p.speed
        p.x+=travel*cos(p.a); p.z+=travel*sin(p.a)
        p.x+=(r.x+t.age*r.speed*cos(r.a)-p.x)*blend
        p.z+=(r.z+t.age*r.speed*sin(r.a)-p.z)*blend
        const rise=clamp((r.y-p.y)*blend,-20*dt,20*dt)
        p.y+=rise
        t.pitch+=(clamp(atan2(rise,Math.max(30,p.speed)*dt),-.14,.18)-t.pitch)*blend
        t.bank+=(clamp(-Math.atan(p.speed*da/dt/9.81),-.55,.55)-t.bank)*blend
      }
      const m=this.models[i]??this.model()
      m.position.set(p.x,p.y,p.z); m.rotation.set(t.bank,-p.a,t.pitch,'YZX')
      m.children[5].visible=(f.time+i*.21)%1.35<.14
      m.children[6].visible=(f.time+i*.21)%1.1<.09
      m.children[3].visible=m.children[4].visible=p.y<1100 || f.night>.3
      m.updateMatrixWorld(true)
    }
  }
}
