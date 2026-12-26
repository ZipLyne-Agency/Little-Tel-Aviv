import type * as THREE from 'three'
import {AirTraffic} from './festival-flight.ts'
import {Atmosphere} from './atmosphere.ts'
import {Cabin} from './cabin.ts'
import {Observations,localHour} from './observations.ts'
import {Day} from './replay.ts'
import {chase,type Pose} from './flight.ts'
import type {WorldFrame} from './world.ts'
import type {City} from './city.ts'
import type {Landmarks} from './landmarks.ts'
import type {Sky} from './light.ts'
import type {LiveFeed} from './live.ts'
import type {RawStop} from './shared/routes.ts'
import type {Ui} from './ui.ts'
import {pick} from './i18n.ts'

interface Host {
  scene:THREE.Scene; city:City; landmarks:Landmarks; camera:THREE.PerspectiveCamera
  ui:Ui; feed:LiveFeed; stops:RawStop[]; sky:Sky; target:THREE.Vector3
  place:(p:Pose)=>void; cancel:()=>void; light:(ms?:number)=>void; calm:boolean
}
type Ride='driver'|'passenger'
const midnight=Date.parse('2026-12-23T00:00:00+02:00')
const timeText=(minute:number)=>[Math.floor(minute/60),Math.floor(minute%60)].map(n=>String(n).padStart(2,'0')).join(':')

/** Only the camera and recorded clock can override the ordinary transit map. */
export class Director {
  private h:Host
  private air=new AirTraffic()
  private sky=new Atmosphere()
  private observe=new Observations()
  private cabin:Cabin
  private time=0
  private minute=480
  private speed=60
  private playing=true
  private subject?:string
  private snapshot=new Day()
  private frame!:WorldFrame
  private lastLight=-Infinity
  private bar=document.createElement('div')
  private label=document.createElement('strong')
  private slider=document.createElement('input')
  private restore?:Pose
  private epoch=0
  mode?:Ride|'replay'
  get inside(){return this.mode==='replay'?undefined:this.mode}
  get vehicle(){return this.subject?this.h.feed.vehicles.get(this.subject):undefined}
  get underground(){return !!this.inside && !!this.vehicle && this.vehicle.route.agency!==2 && this.vehicle.y < -4.2}
  get clock(){return this.time}
  get vehicles(){return this.mode==='replay'?this.snapshot.byId:this.h.feed.vehicles}
  *visible(buses:boolean,trains:boolean,focus?:(v:import('./live.ts').Vehicle)=>boolean){
    for(const v of this.vehicles.values())if((v.route.rail?trains:buses)||focus?.(v)||v===this.vehicle)yield v
  }
  constructor(h:Host){
    this.h=h
    this.cabin=new Cabin(h.feed.routes,h.stops)
    this.cabin.seat=1
    h.scene.add(this.air.group,this.cabin.group,this.sky.group)
    this.bar.className='card playback'
    this.bar.hidden=true
    document.body.append(this.bar)
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&this.mode){e.stopImmediatePropagation();this.close()}
    },true)
  }
  private controls(){
    const el=this.bar
    el.replaceChildren()
    el.hidden=false
    document.documentElement.dataset.playback=this.mode
    const button=(label:string,action:()=>void,active?:boolean)=>{
      const b=document.createElement('button');b.type='button';b.className='soft';b.textContent=label
      if(active!==undefined)b.setAttribute('aria-pressed',String(active))
      b.onclick=action; el.append(b);return b
    }
    const replay=this.mode==='replay'
    if(replay){
      el.append(this.label)
      const range=this.slider
      range.type='range';range.min='0';range.max='1435';range.step='1';range.value=String(this.minute);range.dir='ltr'
      range.setAttribute('aria-label',pick('שעת ההקלטה','Recorded Time'))
      const play=button('',()=>{if(this.minute>=1435)this.minute=0;this.playing=!this.playing;sync()})
      const sync=()=>{play.textContent=this.playing?pick('השהיה','Pause'):pick('הפעלה','Play')}
      sync()
      range.oninput=()=>{this.minute=Number(range.value);this.playing=false;sync()}
      el.append(range)
      const speed=button(this.speed+'×',()=>{this.speed=this.speed===60?300:this.speed===300?900:this.speed===900?1:60;speed.textContent=this.speed+'×'})
      speed.setAttribute('aria-label',pick('מהירות ההפעלה','Playback Speed'))
    }else{
      el.append(this.label)
      for(const mode of ['driver','passenger'] as const)button(mode==='driver'?pick('נהג','Driver'):pick('נוסע','Passenger'),()=>{
        if(this.mode===mode&&mode==='passenger')this.cabin.seat=1-this.cabin.seat
        this.mode=mode;this.controls()
      },this.mode===mode)
    }
    button(replay?pick('חזרה לזמן אמת','Back to Live'):pick('חזרה למפה','Map'),()=>this.close()).classList.add('return')
  }
  ride(id:string,mode:Ride){
    if(!this.h.feed.vehicles.has(id))return
    this.epoch++
    this.h.cancel();this.subject=id;this.mode=mode;this.controls()
  }
  async replay(pose:Pose){
    const token=++this.epoch
    await this.snapshot.load()
    if(token!==this.epoch||this.h.ui.current)return
    this.restore=pose;this.h.cancel();this.mode='replay'
    this.h.feed.hold(true);this.playing=!this.h.calm;this.lastLight=-Infinity
    this.controls()
  }
  close(){
    this.epoch++
    if(!this.mode)return
    const v=this.vehicle,previous=this.restore
    this.mode=undefined;this.subject=undefined;this.restore=undefined;this.lastLight=-Infinity
    delete document.documentElement.dataset.playback
    this.bar.hidden=true;this.h.cancel();this.h.feed.hold(false)
    if(previous)this.h.place(previous)
    else if(v){this.h.place(chase(v));this.h.ui.open({kind:'vehicle',id:v.id})}
    else this.h.ui.open(undefined)
  }
  tick(dt:number,paused:boolean,low:boolean,traffic:boolean) {
    const {feed,camera,target,sky,calm}=this.h
    this.time+=dt
    const replay=this.mode==='replay'
    if(replay){
      if(this.playing){
        this.minute=Math.min(1435,this.minute+dt*this.speed/60)
        if(this.minute===1435){this.playing=false;this.controls()}
      }
      const reports=this.snapshot.vehicles(feed.routes,this.minute/60)
      const text=(reports.length?pick('23.12.26 · כל 5 דק׳','Dec 23, 2026 · 5 min samples'):pick('אין דגימה','No sample'))+' · '+timeText(this.minute)
      if(this.label.textContent!==text){this.label.textContent=text;this.slider.value=String(Math.floor(this.minute));this.slider.setAttribute('aria-valuetext',timeText(this.minute))}
    }else{
      feed.step(dt,paused)
      this.observe.tick(this.air,traffic)
      if(this.inside){
        const v=this.vehicle
        if(!v||feed.stale(v)){this.close();return}
        const text=v.route.short+' · '+pick(...v.route.dest)
        if(this.label.textContent!==text)this.label.textContent=text
        this.h.place(chase(v))
      }
    }
    const now=replay?midnight+this.minute*60000:Date.now()
    if(Math.abs(now-this.lastLight)>30000){this.h.light(now);this.lastLight=now}
    const r=replay?undefined:this.observe.current
    this.frame={time:this.time,dt,hour:localHour(now),night:sky.night,rain:r?.rain??0,haze:r?.haze,wind:r?.wind??0,cloud:r?.cloud??0,storm:!calm&&!!r?.storm,target,camera,dist:camera.position.distanceTo(target),low,vehicles:this.vehicles}
    this.cabin.update(this.frame,this.vehicle,this.inside)
    this.air.update(this.frame,false)
    this.air.group.visible=traffic&&!replay&&!this.air.demo
  }
  draw(dist:number){
    if(!this.frame)return
    const {city,sky,landmarks}=this.h
    this.frame.dist=dist
    this.sky.update(this.frame,sky,city)
    this.sky.group.visible=!this.underground
    if(this.underground){city.group.visible=false;landmarks.group.visible=false}
  }
}
