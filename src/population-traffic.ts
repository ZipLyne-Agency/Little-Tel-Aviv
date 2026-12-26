import type { Spot } from './shared/geo.ts'
import type { Route } from './shared/routes.ts'
import type { WorldFrame } from './world.ts'
import type { Travel } from './population-models.ts'

export function random(id:number) {
  id = Math.imul(id ^ id >>> 16, 0x7feb352d)
  id = Math.imul(id ^ id >>> 15, 0x846ca68b)
  return ((id ^ id >>> 16) >>> 0) / 4294967296
}
export const squared = (p: {x:number;z:number}, q:{x:number;z:number}) => (p.x-q.x)**2 + (p.z-q.z)**2
export const cell = (x:number,z:number) => Math.floor(x/100)*65536+Math.floor(z/100)
export class Local<T extends {x:number;z:number}> {
  cells = new Map<number,T[]>()
  add(p:T) {
    const key = cell(p.x,p.z), group = this.cells.get(key)
    if (group) group.push(p); else this.cells.set(key,[p])
  }
  around(p:{x:number;z:number}, radius:number, use:(q:T)=>void) {
    const range = radius*radius
    for (let x = Math.floor((p.x-radius)/100); x <= Math.floor((p.x+radius)/100); x++) {
      for (let z = Math.floor((p.z-radius)/100); z <= Math.floor((p.z+radius)/100); z++) {
        const list = this.cells.get(x*65536+z)
        if (list) for (const q of list) if (squared(p,q) <= range) use(q)
      }
    }
  }
}

export interface Zebra extends Spot { id:number; half:number; signals:boolean; phase:number; period:number; green:number }
interface Source extends Spot { route:Route; s:number; seed:number }
export interface Driver extends Source { id:number; kind:Travel; speed:number; cruise:number; distance:number; braking:boolean; hidden:boolean }
interface Obstacle extends Spot { half:number; id?:number }
const sample = { x:0,y:0,z:0,a:0 }
function position(d:Driver) {
  const { line } = d.route
  line.sample(d.s,d)
  const a = line.sample(d.s-1.9,sample), x = a.x, z = a.z
  line.sample(d.s+1.9,sample)
  d.a = Math.atan2(sample.z-z,sample.x-x)
  if (d.kind === 'bike' || d.kind === 'scooter') {
    d.x -= Math.sin(d.a)*.86; d.z += Math.cos(d.a)*.86
  }
}

/** Keep only a moving window of traffic. The stops and vehicles are live data,
 * but the road users and the timing of the lights are entirely fictional. */
export class Traffic {
  private starts = new Local<Source>()
  private drivers: Driver[] = []
  private pending: Route[]
  private lanes = new Set<number>()
  private obstacles = new Local<Obstacle>()
  private serial = 0
  private last = {x:Infinity,z:Infinity}
  private refill = 0
  constructor(routes:Map<number,Route>) {
    this.pending = [...routes.values()].filter(r => !r.rail && r.line.length > 25)
      .sort((a,b) => a.line.length - b.line.length)
  }
  private index() {
    // Nearby bus lines share most of their alignment. Sample one stream per
    // direction per 38 m square, with bounded work while the map starts up.
    const near = {i:-1}
    for (let n = 0; n < 28 && this.pending.length; n++) {
      const route = this.pending.pop()!
      near.i = -1
      for (let s = 8+random(route.id)*28; s < route.line.length-9; s += 39) {
        const p = route.line.sample(s,sample,near)
        if (p.y < -.1) continue
        const key = (Math.floor(p.x/38)*4096+Math.floor(p.z/38))*8 + (Math.round(p.a*2/Math.PI)+4)%4
        if (this.lanes.has(key)) continue
        this.lanes.add(key)
        this.starts.add({...p,route,s,seed:key})
      }
    }
    if (!this.pending.length && this.lanes.size) this.lanes.clear()
  }
  private seed(f:WorldFrame, radius:number, full:boolean, focus?:number) {
    const limit = f.low ? 85 : 265, rush = (f.hour >= 7 && f.hour < 10) || (f.hour >= 15 && f.hour < 19)
    const density = f.hour < 5 ? .23 : rush ? .94 : .68
    const available:Source[] = []
    this.starts.around(f.target,radius,p => {
      if (!full && squared(p,f.target) < (radius*.72)**2) return
      if (random(p.seed+this.serial) < density) available.push(p)
    })
    available.sort((a,b) => squared(a,f.target)-squared(b,f.target))
    for (const p of available) {
      if (this.drivers.length >= limit) break
      if (!full && (p.x-f.target.x)*Math.cos(p.a)+(p.z-f.target.z)*Math.sin(p.a) > 0) continue
      if (this.drivers.some(q => Math.abs(q.y-p.y)<2 && squared(p,q) < (Math.cos(p.a-q.a) > .4 ? 22**2 : 3**2))) continue
      const id = 100000000 + ++this.serial, r = random(p.seed+id)
      const kind = r < .09 ? 'scooter' : r < .22 ? 'bike' : r < .36 ? 'taxi' : 'car'
      const cruise = ((r < .22 ? 4.1 : 8.4) + 2.7*random(id)) * (1-f.rain*.18)
      const d:Driver = {...p,kind,id,cruise,speed:cruise,distance:0,braking:false,hidden:false}
      position(d)
      this.drivers.push(d)
    }
    if (this.drivers.length > limit) {
      this.drivers.sort((a,b) => +(b.id === focus)-+(a.id === focus) || squared(a,f.target)-squared(b,f.target))
      this.drivers.length = limit
    }
  }
  update(f:WorldFrame, crossings:Local<Zebra>, focus?:number) {
    if (f.dt > 0 || !this.starts.cells.size) this.index()
    const radius = Math.min(f.low ? 345 : 610, 250+f.dist*.84), dt = Math.min(f.dt,.15)
    const moved = squared(f.target,this.last) > (radius*.36)**2
    this.refill -= dt
    if (moved || this.refill <= 0 || (dt > 0 && this.pending.length && this.drivers.length < 8)) {
      this.drivers = this.drivers.filter(d => d.id === focus || squared(d,f.target) < (radius+60)**2)
      this.seed(f,radius,moved || this.drivers.length < 8,focus)
      this.last.x = f.target.x; this.last.z = f.target.z; this.refill = 2.6
    }
    const nearby = this.obstacles
    nearby.cells.clear()
    for (const v of f.vehicles.values()) {
      if (v.hid || v.alpha < .15 || squared(v,f.target) > (radius+155)**2) continue
      if (v.route.rail) {
        for (let s = 7; s < 72; s += 14) nearby.add({...v.route.line.sample(v.s-v.lag-s,sample),half:7.3})
      } else nearby.add({x:v.x,y:v.y,z:v.z,a:v.a,half:6.9})
    }
    for (const d of this.drivers) {
      if (!d.hidden) nearby.add({x:d.x,y:d.y,z:d.z,a:d.a,id:d.id,half:d.kind === 'bike' || d.kind === 'scooter' ? .88 : 2.18})
    }
    // Live vehicles always have priority. Suppress a fictional vehicle if a
    // position correction places a live bus over it.
    for (const d of this.drivers) {
      const small = d.kind === 'bike' || d.kind === 'scooter', half = small ? .88 : 2.18
      const c = Math.cos(d.a), s = Math.sin(d.a)
      let gap = Infinity
      d.hidden = false
      nearby.around(d,36,q => {
        if (q.id === d.id || Math.abs(q.y-d.y) > 2) return
        const x = q.x-d.x, z = q.z-d.z, u = x*c+z*s, v = Math.abs(z*c-x*s)
        const l = Math.abs(Math.cos(q.a-d.a)), w = Math.abs(Math.sin(q.a-d.a))
        if (v > (small ? .43 : .95) + l*(q.half > 5 ? 1.3 : .94) + w*q.half) return
        const reach = q.half*l + w*1.25 + half
        if (Math.abs(u) < reach-.12 && (!q.id || q.id < d.id)) d.hidden = true
        if (u > 0 && (!q.id || w < .55 || q.id < d.id)) gap = Math.min(gap,u-reach-1.2)
      })
      crossings.around(d,34,q => {
        if (Math.abs(q.y-d.y) > 1.5 || (q.phase > q.green && q.phase < q.period-3) || Math.abs(Math.cos(q.a-d.a)) > .52) return
        const x = q.x-d.x, z = q.z-d.z, u = x*c+z*s
        if (u > half+2.3 && Math.abs(z*c-x*s) < q.half+1) gap = Math.min(gap,u-half-3.6)
      })
      const want = Math.min(d.cruise,Math.sqrt(6*Math.max(0,gap)))
      d.braking = want < d.speed-.1 || want < .25
      if (dt > 0) {
        d.speed = Math.max(0,d.speed+Math.max(-5*dt,Math.min(2.2*dt,want-d.speed)))
        const step = Math.max(0,Math.min(gap,d.speed*dt))
        d.distance += step; d.s += step
        position(d)
      }
    }
    this.drivers = this.drivers.filter(d => d.s < d.route.line.length-1 && d.y > -.3)
    return this.drivers
  }
}
