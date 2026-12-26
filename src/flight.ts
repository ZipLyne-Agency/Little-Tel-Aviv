import * as THREE from 'three'
import type {Vehicle} from './live.ts'

export type Pose = { x:number; z:number; d:number; p:number; a:number }
export const beach = {x:-2284, z:-984, d:85, p:1.36, a:-.67}
const skyline = {x:148,z:-490,d:670,p:1.09,a:-.92}
export const smooth = (n:number) => THREE.MathUtils.smootherstep(n,0,1)
export function mixPose(a:Pose,b:Pose,t:number):Pose {
  const lerp = (x:number,y:number) => x+(y-x)*t
  return {x:lerp(a.x,b.x),z:lerp(a.z,b.z),d:Math.exp(lerp(Math.log(a.d),Math.log(b.d))),p:lerp(a.p,b.p),a:a.a+Math.atan2(Math.sin(b.a-a.a),Math.cos(b.a-a.a))*t}
}
/** Select a subject with useful motion, enough track left and a clear sightline. */
export function scout(vehicles: Iterable<Vehicle>, under:boolean, visible:(v:Vehicle)=>boolean=()=>true) {
  let best:Vehicle|undefined, top=-Infinity
  for(const v of vehicles) {
    if (v.alpha<.45 || v.hid || v.route.line.length-v.s<100) continue
    const score = (v.route.rail ? 12000 : 0) + ((v.y < -3)===under ? 3600 : 0) + Math.min(v.speed,10)*180
      - Math.hypot(v.x-120,v.z+400) + Math.min(v.route.line.length-v.s,900)
    if(score>top && visible(v)) { top=score; best=v }
  }
  return best
}
export function chase(v:Vehicle, angle=.46, d=119):Pose {
  return {x:v.x,z:v.z,d,p:v.y < -2 ? .65:1.06,a:-Math.PI/2-v.a+angle}
}
/** Keyframes in ground coordinates keep the lens pointed at the tracked subject during a dive. */
export function tour(t:number, v:Vehicle|undefined, home:Pose, playing=true): Pose {
  const close = v?chase(v,.38,125):{...home,d:265}
  const above = {...skyline,d:1160,p:.72,a:-.42}
  const harbour = {...beach,x:-2290,z:-980,d:172,p:1.39,a:-.88}
  const game = playing?{x:-2287.8,z:-982,d:24,p:1.37,a:-1.18}:{x:-2274,z:-989,d:67,p:1.43,a:-1.43}
  if(t<2.7) return mixPose(harbour,beach,smooth(t/2.7))
  if(t<3.8) return mixPose(beach,game,smooth((t-2.7)/1.1))
  if(t<6.3) return mixPose(game,{...beach,d:780,p:.79,a:-1.49},smooth((t-3.8)/2.5))
  if(t<10.8) return mixPose({...beach,d:780,p:.79,a:-1.49},skyline,smooth((t-6.3)/4.5))
  if(t<12.8) return mixPose(skyline,above,smooth((t-10.8)/2))
  if(t<16.3) return mixPose(above,close,smooth((t-12.8)/3.5))
  if(t<18) return close
  return mixPose(close,home,smooth((t-18)/3.2))
}
