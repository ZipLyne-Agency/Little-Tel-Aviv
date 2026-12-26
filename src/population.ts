import * as THREE from 'three'
import { Line, type Spot } from './shared/geo.ts'
import type { RawStop, Route } from './shared/routes.ts'
import type { WorldFrame } from './world.ts'
import { Miniatures } from './population-models.ts'
import { Local, Traffic, random, squared, type Zebra } from './population-traffic.ts'

type Activity = [string,string]
interface Person extends Spot { id:number; name:string; activity:Activity }
interface Walk { x:number; z:number; id:number; line:Line }
interface Stop extends Spot { index:number }
interface Trip {
  person:Person; bus:string; origin:Stop; destination:Stop; at:number
  stage:'boarding'|'riding'|'leaving'|'arrived'; elapsed:number; from:Spot
  stroll?: { line:Line; start:number; direction:number; span:number }
}

const names = ['Noa','Eli','Lior','Alma','Yuval','Maya','Amit','Tamar','Yoni','Roni','Omer','Shira','Dani','Yael','Yara','Nour','Lina','Amir','Samir','Gal','Oren','Adi','Itai','Hila','Lia','Nadav','Mika','Yasmin','Aviv','Ari','Sami','Ruth']
const routine:Activity[][] = [
  [['הליכה לקפה של הבוקר','Walking to get coffee'],['בדרך לעבודה','Heading to work'],['בדרך ללימודים','On the way to class']],
  [['בהפסקת צהריים','Out for lunch'],['בדרך לשוק','Walking to the market'],['בסיבוב בשכונה','Exploring the neighborhood']],
  [['בדרך הביתה','Heading home'],['בדרך לפגוש חברים','Meeting friends'],['בדרך לאימון','On the way to a workout']],
  [['בטיול ערב','Taking an evening stroll'],['בדרך לארוחת ערב','Heading to dinner'],['בדרך למשמרת לילה','Heading to the night shift']],
]
const waiting:Activity = ['בהמתנה לאוטובוס','Waiting for the bus']
const crossing:Activity = ['במעבר חצייה','Crossing the street']
const atLight:Activity = ['בהמתנה לחצייה','Waiting to cross']
const jogging:Activity = ['בריצה','Out for a run']
const cycling:Activity = ['ברכיבה על אופניים','Cycling across town']
const scooter:Activity = ['ברכיבה על קורקינט','Riding a scooter']
const boarding:Activity = ['בעלייה לאוטובוס','Boarding the bus']
const leaving:Activity = ['בירידה מהאוטובוס','Getting off the bus']
const arrived:Activity = ['הגעה ליעד','Arrived at the stop']
const empty = () => ({x:0,y:0,z:0,a:0})
const nameOf = (id:number) => names[Math.floor(random(id+9281)*names.length)]
const personAt = (id:number,p:Spot,activity:Activity):Person => ({id,name:nameOf(id),x:p.x,y:p.y,z:p.z,a:p.a,activity})
function shift(p:Spot, along:number, side:number) {
  const c = Math.cos(p.a), s = Math.sin(p.a)
  p.x += c*along-s*side; p.z += s*along+c*side
  return p
}
function approach(p:Spot, from:Spot, to:Spot, t:number) {
  p.x = from.x+(to.x-from.x)*t; p.y = from.y+(to.y-from.y)*t; p.z = from.z+(to.z-from.z)*t
  p.a = Math.atan2(to.z-from.z,to.x-from.x)
}

export class Population {
  private models = new Miniatures()
  readonly group = this.models.group
  private traffic:Traffic
  private streets = new Local<Walk>()
  private zebras = new Local<Zebra>()
  private stops = new Local<Stop>()
  private stopByIndex = new Map<number,Stop>()
  private trips = new Map<number,Trip>()
  private people = new Map<number,Person>()
  private visible:Person[] = []
  private nearest?: Person
  private focus?: number
  private worker?: Worker
  private requested = {x:Infinity,z:Infinity}
  private center = new THREE.Vector3()
  private clock?:number
  private frame?:WorldFrame
  private count = 0
  private reach = 0
  private nearestDistance = Infinity

  constructor(routes:Map<number,Route>, stops:RawStop[]) {
    this.group.name = 'Street life'
    this.traffic = new Traffic(routes)
    for (const r of routes.values()) if (!r.rail) for (const {stop,s} of r.stops) {
      if (this.stopByIndex.has(stop) || !stops[stop]) continue
      const [,,,x,z] = stops[stop], p = r.line.sample(s,empty())
      if (squared(p,{x,z}) > 16**2 || p.y < -.1) continue
      const q = {index:stop,x,z,y:p.y,a:p.a}
      this.stops.add(q); this.stopByIndex.set(stop,q)
    }
    if (typeof Worker !== 'undefined') {
      const worker = new Worker(new URL('./population.worker.ts',import.meta.url), {type:'module'})
      worker.onmessage = ({data}) => {
        if (data.ready) { this.worker = worker; this.request() }
        if (data.zebra) this.addCrossings(data.zebra)
        if (data.paths) this.addPaths(data.paths,data.tile)
      }
    }
  }
  private request() {
    if (!this.worker || !this.frame || squared(this.requested,this.center) < 240**2) return
    this.requested = {x:this.center.x,z:this.center.z}
    this.worker.postMessage([this.center.x,this.center.z])
  }
  private addCrossings(data:Float32Array) {
    for (let i = 0; i < data.length; i += 6) {
      const half = data[i+4]/2, signals = !!data[i+5], green = Math.max(15,Math.ceil((2*half+3)/1.35)+3)
      this.zebras.add({id:50000000+i,x:data[i],z:data[i+1],y:data[i+2],a:data[i+3],half,signals,phase:0,green,period:green+(signals ? 36 : 27)})
    }
  }
  private addPaths(data:Float32Array,tile:number) {
    for (let i = 0,n = 0; i < data.length; n++) {
      const size = data[i++]*2, line = new Line(data.subarray(i,i+size))
      i += size
      const {x,z} = line.sample(line.length*.5,empty())
      this.streets.add({x,z,line,id:1000000+tile*500000+n*8})
    }
  }

  release(){this.focus=undefined}
  clearJourneys(){this.trips.clear();this.focus=undefined}
  pavement(x:number,z:number){
    let best=90, point:Spot|undefined
    this.streets.around({x,z},160,walk=>{
      const m=walk.line.match(x,z)
      if(m.off>=best||walk.line.length<6)return
      const p=walk.line.sample(Math.max(1,Math.min(walk.line.length-1,m.s)),empty())
      if(Math.abs(p.y)>1)return
      if(m.s>walk.line.length/2)p.a+=Math.PI
      point=p;best=m.off
    })
    if(!point)this.stops.around({x,z},260,q=>{
      const d=Math.hypot(q.x-x,q.z-z)
      if(q.y<1&&(!point||d<best)){best=d;point=shift({...q},-2,1.7)}
    })
    return point
  }
  /** With no id select the nearest fictional person to the map's focus. */
  person(id?:number):Person|undefined {
    let p = id === undefined ? this.nearest : this.people.get(id)
    // The city overview and the sea can both have no visible pedestrians.
    // Keep the follow action useful while approaching from either one.
    if (!p && id === undefined) {
      let closest = Infinity
      for (const q of this.stopByIndex.values()) {
        const d = squared(q,this.center)
        if (d < closest) { closest = d; p = this.passenger(q,0) }
      }
      if (p) this.people.set(p.id,p)
    }
    if (!p && id !== undefined && id > 0 && id < 1000000) {
      const q = this.stopByIndex.get(Math.floor((id-1)/8))
      if (q && (id-1)%8 < 4) p = this.passenger(q,(id-1)%8)
    }
    if (p) this.focus = p.id
    return p
  }
  pick(camera:THREE.Camera, ndc:THREE.Vector2):number|undefined {
    const ray = new THREE.Raycaster(), foot = new THREE.Vector3(), head = new THREE.Vector3()
    ray.setFromCamera(ndc,camera)
    let best = Infinity, picked:number|undefined
    for (const p of this.visible) {
      foot.set(p.x,p.y+.22,p.z); head.set(p.x,p.y+1.66,p.z)
      const distance = ray.ray.origin.distanceTo(head)
      const r = Math.min(2.3,.31+distance*.005)
      const score = ray.ray.distanceSqToSegment(foot,head)/(r*r)
      if (score > 1 || score+distance*.0005 >= best) continue
      best = score+distance*.0005; picked = p.id
    }
    return picked
  }

  private human(p:Person, step:number, moving:boolean, mode:'walk'|'bike'|'scooter'='walk', aboard=false) {
    const f = this.frame!, d = squared(p,this.center)
    if (p.id !== this.focus && (this.count >= (f.low ? 130 : 440) || d > this.reach**2)) return
    this.people.set(p.id,p)
    if (d < this.nearestDistance && !aboard) { this.nearest = p; this.nearestDistance = d }
    if (aboard || !this.group.visible || f.dist > (f.low ? 580 : 1000)) return
    // At eye level a passerby at arm's length would fill the lens.
    if(f.camera.fov>60 && squared(p,f.camera.position)<1.8**2)return
    this.visible.push(p); this.count++
    const near = squared(p,f.camera.position) < (f.low ? 75 : 145)**2 || p.id === this.focus
    this.models.human(p,p.id,mode,step,moving,near,f.rain,f.wind)
  }
  private walk(path:Walk) {
    const f = this.frame!, time = this.clock!, length = path.line.length
    const busy = f.hour < 5 ? .17 : f.hour < 7 || f.hour > 22 ? .43 : 1
    const period = f.hour < 5 || f.hour >= 20 ? 3 : f.hour < 11 ? 0 : f.hour < 16 ? 1 : 2
    const n = Math.min(6,Math.ceil(length/18))
    for (let i = 0; i < n; i++) {
      const id = path.id+i
      if (id !== this.focus && this.count >= (f.low ? 130 : 440)) continue
      if (id !== this.focus && random(id+19) > busy*(1-f.rain*.31)) continue
      const run = id%11 === 2 && f.rain < .4
      const speed = (run ? 2.72 : 1.08)+random(id+7)*.52+f.rain*.65
      const stride = run ? .96 : .67, rest = run ? 1 : 2+random(id+5)*7
      const leg = length/speed+rest, t = (time + random(id)*leg*2)%(2*leg)
      const u = t%leg, moving = u*speed < length, s = Math.min(length,u*speed)
      const p = personAt(id,empty(),run ? jogging : routine[period][id%3])
      path.line.sample(t < leg ? s : length-s,p)
      if (t >= leg) p.a += Math.PI
      shift(p,0,.25)
      if (!moving) p.a += Math.PI*THREE.MathUtils.smoothstep(u-length/speed,rest-.95,rest)
      const dog=id%13===4&&!run&&f.rain<.55
      if(dog)p.activity=['בטיול עם הכלב','Walking the dog']
      this.human(p,s*Math.PI/stride,moving)
      if(dog&&this.group.visible&&squared(p,f.camera.position)<90**2)this.models.dog(p,s*5,id)
    }
  }
  private cross(q:Zebra) {
    const f = this.frame!
    const cycle = this.clock!+random(q.id)*q.period*2
    q.phase = cycle%q.period
    if (squared(q,this.center) > (this.reach+20)**2) return
    if (q.signals && this.group.visible) this.models.signal(q,q.half,q.phase,q.green,q.period,squared(q,f.camera.position)<160**2)
    const n = f.hour < 5 ? 1 : q.signals ? 3 : 2
    for (let i = 0; i < 3; i++) {
      const id = q.id+i
      if (id !== this.focus && (i >= n || random(id+82) > (f.hour < 5 ? .2 : .76))) continue
      const direction = (Math.floor(cycle/q.period)+i)%2 ? -1 : 1
      const end = q.half+1.39, elapsed = q.phase-1-i*.43
      const s = THREE.MathUtils.clamp(elapsed*1.48,0,end*2), moving = s > 0 && s < 2*end
      const p = personAt(id,q,moving ? crossing : atLight)
      shift(p,(s-end)*direction,(i-1)*.83)
      if ((s === 2*end ? -direction : direction) < 0) p.a += Math.PI
      this.human(p,s*Math.PI/.7,moving)
    }
  }
  private passenger(q:Stop,i:number) {
    const id = 1+q.index*8+i, p = personAt(id,q,waiting)
    shift(p,(i-1.5)*.86,-.38-random(id)*.22)
    p.a -= 1.4+.15*Math.sin((this.clock ?? 0)*.9+id)
    return p
  }
  private commuters() {
    const f = this.frame!
    const arrivals = new Map<number,{bus:string;destination:Stop;at:number}>()
    for (const v of f.vehicles.values()) {
      if (v.route.rail || v.id.startsWith('archive') || v.hid || v.speed > 1.2 || v.alpha < .5 || squared(v,this.center) > (this.reach+20)**2) continue
      const line = v.route.stops
      for (let i = 0; i < line.length-1; i++) {
        const here = line[i], q = this.stopByIndex.get(here.stop)
        if (!q || Math.abs(here.s-v.s+v.lag)>8 || squared(q,v) > 13**2 || Math.abs(q.y-v.y)>1.5) continue
        const next = line[Math.min(i+1+here.stop%3,line.length-1)], destination = this.stopByIndex.get(next.stop)
        if (destination) arrivals.set(here.stop,{bus:v.id,destination,at:next.s})
      }
    }
    this.stops.around(this.center,this.reach,q => {
      const n = f.hour < 5 ? 1 : 2+q.index%3
      for (let i = 0; i < 4; i++) {
        const id = 1+q.index*8+i
        if (this.trips.has(id) || (i >= n && id !== this.focus)) continue
        const p = this.passenger(q,i)
        const bus = arrivals.get(q.index)
        if (bus && f.dt > 0 && (i === 0 || id === this.focus)) {
          this.trips.set(id,{person:p,origin:q,...bus,stage:'boarding',elapsed:0,from:{...p}})
        } else this.human(p,0,false)
      }
    })
    for (const [id,trip] of this.trips) {
      const p = trip.person, v = f.vehicles.get(trip.bus)
      if (id !== this.focus && squared(this.center,p) > (this.reach+190)**2) { this.trips.delete(id); continue }
      const dt = Math.min(.2,f.dt)
      trip.elapsed += dt
      if (dt > 0 && (trip.stage === 'boarding' || trip.stage === 'riding')) {
        if (!v || v.hid || v.alpha <= .05) {
          // A bus can disappear from the feed before its scheduled stop.
          // Leave its rider at the closest known kerb instead of at a future stop.
          let closest = Infinity
          for (const q of this.stopByIndex.values()) {
            const d = squared(q,p)
            if (d < closest) { closest = d; trip.destination = q }
          }
          trip.stage = 'arrived'; trip.elapsed = 0
        } else {
          const door = shift({x:v.x,y:v.y,z:v.z,a:v.a},3.9,1.21)
          if (trip.stage === 'boarding') {
            p.activity = boarding
            const duration = Math.max(.9,Math.sqrt(squared(trip.from,door))/1.85)
            approach(p,trip.from,door,Math.min(1,trip.elapsed/duration))
            if (trip.elapsed >= duration || v.speed > 2) { trip.stage = 'riding'; trip.elapsed = 0 }
          }
          if (trip.stage === 'riding') {
            const seat = shift({x:v.x,y:v.y+.78,z:v.z,a:v.a},1.4,.74)
            Object.assign(p,seat)
            p.activity = [`בנסיעה בקו ${v.route.short}`,`Riding bus ${v.route.short}`]
            if (v.s-v.lag > trip.at+14) {
              const next = v.route.stops.find(q => q.s > v.s-v.lag && this.stopByIndex.has(q.stop))
              if (next) { trip.at = next.s; trip.destination = this.stopByIndex.get(next.stop)! }
            }
            if (v.s-v.lag >= trip.at-5 && squared(v,trip.destination) < 14**2 && v.speed < 2) {
              trip.from = door; trip.stage = 'leaving'; trip.elapsed = 0
            }
          }
        }
      }
      if (trip.stage === 'leaving') {
        p.activity = leaving
        const t = Math.min(1,trip.elapsed*1.5/Math.max(1,Math.sqrt(squared(trip.from,trip.destination))))
        approach(p,trip.from,trip.destination,t)
        if (t === 1) { trip.stage = 'arrived'; trip.elapsed = 0 }
      }
      let moving = trip.stage !== 'arrived'
      if (trip.stage === 'arrived') {
        Object.assign(p,{x:trip.destination.x,y:trip.destination.y,z:trip.destination.z,a:trip.destination.a})
        p.activity = arrived
        if (trip.elapsed > 18 && id !== this.focus) { this.trips.delete(id); continue }
        if (trip.elapsed >= 2 && !trip.stroll && Math.abs(p.y)<.2) {
          let best = 2.6
          this.streets.around(p,58,({line}) => {
            const {s,off} = line.match(p.x,p.z)
            if (off >= best) return
            best = off
            trip.stroll = {line,start:s,direction:s>line.length*.5 ? -1 : 1,span:Math.max(s,line.length-s)}
          })
        }
        if (trip.stroll) {
          const {line,start,direction,span} = trip.stroll
          const t = Math.max(0,trip.elapsed-2), d = Math.min(span,Math.max(0,t-1.8)*1.36)
          const to = line.sample(start+direction*d,empty())
          if (t < 1.8) approach(p,trip.destination,to,t/1.8)
          else { Object.assign(p,to); if (direction < 0) p.a += Math.PI }
          moving = d < span
          if (moving) p.activity = routine[f.hour < 12 ? 0 : f.hour < 17 ? 1 : 2][id%3]
        }
      }
      this.human(p,trip.elapsed*7,moving,'walk',trip.stage === 'riding')
    }
  }
  update(f:WorldFrame) {
    this.frame = f
    if (this.clock === undefined || f.dt > 0) this.clock = f.time
    this.center.copy(f.target)
    this.reach = Math.min(f.low ? 185 : 335,120+f.dist*.76)
    this.group.visible = f.dist < (f.low ? 950 : 1700)
    this.people.clear(); this.visible.length = 0; this.count = 0
    this.nearestDistance = Infinity; this.nearest = undefined
    this.models.begin()
    if (this.group.visible || this.focus !== undefined) {
      this.request()
      this.zebras.around(this.center,Math.min(f.low ? 450 : 720,360+f.dist),q => this.cross(q))
      const drivers = this.traffic.update(f,this.zebras,this.focus)
      for (const d of drivers) {
        if (d.hidden && d.id !== this.focus) continue
        if (d.kind === 'car' || d.kind === 'taxi') {
          if (this.group.visible) this.models.car(d,d.id,d.kind === 'taxi',squared(d,f.camera.position)<(f.low ? 110 : 220)**2,f.night,d.braking)
        } else this.human(personAt(d.id,d,d.kind === 'bike' ? cycling : scooter),d.distance*2,d.speed>.1,d.kind)
      }
      this.commuters()
      const paths:Walk[] = []
      this.streets.around(this.center,this.reach+55,q => paths.push(q))
      paths.sort((a,b) => squared(a,this.center)-squared(b,this.center))
      for (const path of paths) this.walk(path)
    }
    this.models.end()
  }
}
