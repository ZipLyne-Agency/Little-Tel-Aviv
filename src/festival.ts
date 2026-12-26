import * as THREE from 'three'
import { AirTraffic, type Flight } from './festival-flight.ts'
import { Match, Marathon, Holiday } from './festival-events.ts'
import { Soundscape } from './festival-sound.ts'
import type { WorldFrame } from './world.ts'

export type FestivalMode='match'|'marathon'|'holiday'|'flight'|undefined

/** Events are staged only on demand. Reported aircraft belong to the ordinary city as well. */
export class Festival {
  readonly group=new THREE.Group()
  private air=new AirTraffic()
  private events=new Map<string,Match|Marathon|Holiday>()
  private audio?:Soundscape
  constructor(){this.group.add(this.air.group)}
  get demo(){return this.air.demo}
  plane(){return this.air.plane()}
  flights(input:Flight[]){this.air.flights(input)}
  async sound(on:boolean):Promise<void> {
    if(!on) {
      const previous=this.audio
      this.audio=undefined
      await previous?.context.close()
      return
    }
    const audio=this.audio??=new Soundscape()
    try { await audio.context.resume() }
    catch(error) {
      if(this.audio===audio) { this.audio=undefined; await audio.context.close(); throw error }
    }
  }
  update(f:WorldFrame,mode:FestivalMode):void {
    this.air.update(f,mode==='flight')
    if(mode && mode!=='flight' && !this.events.has(mode)) {
      const scene=mode==='match'?new Match():mode==='marathon'?new Marathon():new Holiday()
      this.events.set(mode,scene); this.group.add(scene.group)
    }
    for(const [key,event] of this.events) {
      event.group.visible=key===mode && Math.hypot(f.target.x-event.group.position.x,f.target.z-event.group.position.z)<900+f.dist
      if(event.group.visible) event.update(f.time,f.low)
    }
    this.audio?.update(f,mode,this.demo && mode!=='flight'?undefined:this.plane())
  }
}
