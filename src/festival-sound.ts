import type { WorldFrame } from './world.ts'
import type { Flight } from './festival-flight.ts'
import type { FestivalMode } from './festival.ts'

const clamp=(v:number)=>Math.max(0,Math.min(1,v))
const attenuate=(d:number,r:number)=>1/(1+(d/r)**2)

/** The graph only exists while enabled. A fixed number of voices serves any fleet size. */
export class Soundscape {
  readonly context=new AudioContext()
  private voices:ReturnType<Soundscape['voice']>[]=[]
  private last=-1
  constructor() {
    const ctx=this.context, master=ctx.createGain()
    master.gain.value=.52
    master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination)
    const noise=ctx.createBuffer(1,ctx.sampleRate*6,ctx.sampleRate)
    const data=noise.getChannelData(0)
    for(let i=0;i<data.length;i++) data[i]=Math.random()*2-1
    for(const hz of [420,145,3500,210,960,130,620,1050,85]) this.voices.push(this.voice(master,noise,hz))
    for(const hz of [57,180,105]) this.voices.push(this.voice(master,undefined,hz))
  }
  private voice(master:GainNode,noise:AudioBuffer|undefined,hz:number) {
    const ctx=this.context, gain=ctx.createGain(), pan=ctx.createStereoPanner()
    gain.gain.value=0; gain.connect(pan).connect(master)
    let frequency:AudioParam
    if(noise) {
      const source=ctx.createBufferSource(), filter=ctx.createBiquadFilter()
      source.buffer=noise; source.loop=true
      filter.type='bandpass'; filter.Q.value=.74
      source.connect(filter).connect(gain); source.start(0,Math.random()*noise.duration)
      frequency=filter.frequency
    } else {
      const osc=ctx.createOscillator()
      osc.type='triangle'; osc.connect(gain); osc.start(); frequency=osc.frequency
    }
    frequency.value=hz
    return (volume:number,balance=0,pitch=hz)=>{
      gain.gain.setTargetAtTime(clamp(volume),ctx.currentTime,.095)
      pan.pan.setTargetAtTime(Math.max(-1,Math.min(1,balance)),ctx.currentTime,.12)
      frequency.setTargetAtTime(pitch,ctx.currentTime,.14)
    }
  }
  update(f:WorldFrame,mode:FestivalMode,plane:Flight|undefined) {
    const now=this.context.currentTime
    if(now-this.last<.075 || this.context.state!=='running') return
    this.last=now
    const [surf,city,rain,wind,rail,road,jet,crowd,boom,motor,wire,turbine]=this.voices
    const {x,y,z}=f.target, basis=f.camera.matrixWorld.elements
    const pan=(sx:number,sz:number)=>((sx-x)*basis[0]+(sz-z)*basis[2])/Math.max(18,Math.hypot(sx-x,sz-z))
    const coast=-2580-z*.33, t=f.time, near=attenuate(f.dist,650), land=clamp((x-coast+100)/220)
    const wave=.5+.32*Math.sin(t*1.05)+.18*Math.sin(t*1.73)
    surf((.15+.28*wave)*attenuate(x-coast,340)*near,pan(coast,z),320+570*wave)
    city(.24*land*attenuate(y,230)*(.9-.5*f.night)*(.45+.55*near),0,140+25*Math.sin(t*.47))
    rain(.17*clamp(f.rain),.04*Math.sin(t),3200+460*Math.sin(t*.37))
    wind(.17*clamp(f.wind/14)*(.75+.25*Math.sin(.85*t)),.42*Math.sin(t*.3),190+12*clamp(f.wind/15))
    let train=0, car=0, tp=0, cp=0, ts=0, cs=0
    for(const v of f.vehicles.values()) {
      if(v.hid || v.alpha<=0) continue
      const value=v.alpha*attenuate(Math.hypot(v.x-x,v.z-z,v.y-y),v.route.rail?125:67)*near
      if(v.route.rail && value>train) { train=value; tp=pan(v.x,v.z); ts=Math.min(30,Math.abs(v.speed)) }
      if(!v.route.rail && value>car) { car=value; cp=pan(v.x,v.z); cs=Math.min(30,Math.abs(v.speed)) }
    }
    road(.35*car,cp,110+cs*13); motor(.038*car,cp,53+cs*3)
    const roll=train*clamp(ts/4)
    rail(roll*(.14+.12*Math.abs(Math.sin(t*ts*.5))),tp,540+ts*40)
    wire(.019*roll,tp,156+ts*16)
    const air=plane?attenuate(Math.hypot(plane.x-x,plane.y-y,plane.z-z),380)*near:0
    const ap=plane?pan(plane.x,plane.z):0
    jet(.4*air,ap,310+(plane?.speed??0)*1.4); turbine(.027*air,ap,92+(plane?.speed??0)*.5)
    const audience=mode==='match'?attenuate(Math.hypot(x+2681.5,z-2021.7),220):mode==='marathon'?attenuate(Math.hypot(x+2256,z+725),105):0
    crowd(audience*near*(.19+.18*Math.max(0,Math.sin(t*1.4))),0,700+180*Math.sin(t*1.6))
    const burst=Math.exp(-6*((t+7.65-1.6)% .85))
    const thunder=f.storm?Math.exp(-1.7*((t+13-3.45-1.7*Math.sin(Math.floor(t/13)*17))%13)):0
    boom(mode==='holiday'?burst*.85*attenuate(Math.hypot(x+2720,z+725),490):thunder*.9,pan(-2720,z),87+burst*78)
  }
}
