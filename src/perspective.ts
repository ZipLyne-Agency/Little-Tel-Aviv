import * as THREE from 'three'
import {inFrame} from './shared/geo.ts'
import {footprints, type ExhibitionData} from './heritage-sites.ts'

/** Walk the actual plan at eye height. Drag on the left to move and on the right to look. */
export class Wander {
  active=false
  x=0
  z=0
  yaw=0
  pitch=0
  private keys=new Set<string>()
  private hands=new Map<number,{x:number;y:number;move:boolean}>()
  private forward=0
  private right=0
  private walls:number[][]=[]
  private atX=Infinity
  private atZ=Infinity
  private base?:[number,number]
  tilt=false
  private roll=0
  private lean=0
  constructor(canvas:HTMLCanvasElement) {
    canvas.addEventListener('pointerdown',e=>{
      if(!this.active)return
      canvas.setPointerCapture(e.pointerId)
      this.hands.set(e.pointerId,{x:e.clientX,y:e.clientY,move:e.clientX<innerWidth*.44})
    })
    canvas.addEventListener('pointermove',e=>{
      const h=this.hands.get(e.pointerId)
      if(!h)return
      const dx=e.clientX-h.x, dy=e.clientY-h.y
      if(h.move){this.forward=THREE.MathUtils.clamp(-dy/55,-1,1);this.right=THREE.MathUtils.clamp(dx/55,-1,1)}
      else { this.yaw+=dx*.005; this.pitch=THREE.MathUtils.clamp(this.pitch-dy*.004,-1,1); h.x=e.clientX;h.y=e.clientY }
    })
    for(const type of ['lostpointercapture','pointerup','pointercancel'] as const)canvas.addEventListener(type,e=>{
      if(this.hands.get(e.pointerId)?.move)this.forward=this.right=0
      this.hands.delete(e.pointerId)
    })
    window.addEventListener('keydown',e=>{if(this.active)this.keys.add(e.code)})
    window.addEventListener('keyup',e=>this.keys.delete(e.code))
    addEventListener('blur',()=>this.clear())
  }
  clear(){this.hands.clear();this.keys.clear();this.forward=this.right=0}
  private orient=(e:DeviceOrientationEvent)=>{
    if(e.gamma===null||e.beta===null)return
    this.base??=[e.gamma,e.beta]
    this.roll=THREE.MathUtils.clamp(e.gamma-this.base[0],-30,30)*.01
    this.lean=THREE.MathUtils.clamp(e.beta-this.base[1],-30,30)*.009
  }
  async toggle(){
    if(this.tilt){removeEventListener('deviceorientation',this.orient);this.tilt=false;this.base=undefined;this.roll=this.lean=0;return}
    const api=DeviceOrientationEvent as typeof DeviceOrientationEvent & {requestPermission?:()=>Promise<string>}
    if(api.requestPermission && await api.requestPermission()!=='granted')throw Error('motion')
    addEventListener('deviceorientation',this.orient)
    this.tilt=true
  }
  leanView(camera:THREE.PerspectiveCamera){
    if(!this.tilt)return
    camera.rotateY(-this.roll);camera.rotateX(this.lean)
  }
  move(dt:number,camera:THREE.PerspectiveCamera,data?:ExhibitionData){
    if(data && Math.hypot(this.atX-this.x,this.atZ-this.z)>60) {
      this.atX=this.x; this.atZ=this.z; this.walls=[]
      footprints(data,this.x,this.z,230,ring=>this.walls.push(ring))
    }
    const down=(k:string)=>Number(this.keys.has(k))
    this.yaw+=(down('ArrowRight')-down('ArrowLeft'))*dt*1.8
    const d=(this.forward+down('KeyW')-down('KeyS')+down('ArrowUp')-down('ArrowDown'))*dt*5
    const r=(this.right+down('KeyD')-down('KeyA'))*dt*5
    const x=this.x+d*Math.sin(this.yaw)+r*Math.cos(this.yaw),z=this.z-d*Math.cos(this.yaw)+r*Math.sin(this.yaw)
    if((d||r)&&inFrame(x,z)&&!this.walls.some(ring=>{
      const a=x-this.atX,b=z-this.atZ; let inside=false
      for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2)if((ring[i+1]>b)!==(ring[j+1]>b)&&a<(ring[j]-ring[i])*(b-ring[i+1])/(ring[j+1]-ring[i+1])+ring[i])inside=!inside
      return inside
    })) {this.x=x;this.z=z}
    camera.position.set(this.x,1.75,this.z)
    camera.rotation.set(this.pitch,-this.yaw,0,'YXZ')
    camera.near=.08;camera.fov=72
  }
}

/** Present a scaled exhibition block on a tracked plane. Only enabled on WebXR hardware. */
export async function tabletop(model:THREE.Group,renderer:THREE.WebGLRenderer) {
  const session=await navigator.xr!.requestSession('immersive-ar',{requiredFeatures:['hit-test']})
  const stage=new THREE.Scene(), anchor=new THREE.Group(), camera=new THREE.PerspectiveCamera()
  const host=model.parent!, prev=renderer.getClearAlpha()
  const center=model.position.clone(),light=new THREE.DirectionalLight(0xfff5ec,2.3)
  light.position.set(2,6,4)
  stage.add(anchor,new THREE.HemisphereLight(0xffffff,0xf1dabc,2),light)
  const offset=new THREE.Group()
  offset.scale.setScalar(.0012)
  offset.position.copy(center).multiplyScalar(-.0012)
  anchor.add(offset); anchor.visible=false; anchor.matrixAutoUpdate=false
  let fixed=false, source:XRHitTestSource|undefined
  session.addEventListener('select',()=>{ if(anchor.visible)fixed=!fixed })
  session.addEventListener('end',()=>{
    source?.cancel();renderer.setAnimationLoop(null); renderer.xr.enabled=false
    host.add(model);model.updateMatrixWorld(true);renderer.setClearAlpha(prev)
  },{once:true})
  try{
    renderer.xr.enabled=true;renderer.xr.setReferenceSpaceType('local')
    await renderer.xr.setSession(session)
    source=await session.requestHitTestSource!({space:await session.requestReferenceSpace('viewer')})
    if(!source)throw Error('hit test')
    offset.add(model);renderer.setClearAlpha(0)
    renderer.setAnimationLoop((_,frame)=>{
      const space=renderer.xr.getReferenceSpace()
      if(frame&&space&&!fixed){
        const hit=frame.getHitTestResults(source!)[0]?.getPose(space)
        if(hit){anchor.matrix.fromArray(hit.transform.matrix);anchor.matrixWorldNeedsUpdate=true;anchor.visible=true}
      }
      renderer.render(stage,camera)
    })
  }catch(error){await session.end();throw error}
}
