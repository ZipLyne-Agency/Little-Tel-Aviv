import * as THREE from 'three'
import taxiPaths from './shared/sherut.json'
import {inFrame,toX,toZ} from './shared/geo.ts'
import type {Mobility,Traffic, Rental} from './shared/mobility.ts'
import {pick,distance,minutes} from './i18n.ts'

type Infrastructure=Record<number,[string,...number[]][]>
export type Pin={x:number;z:number;title:string;detail:string;mark:string;color:string;at?:number;expires?:number;url?:string;path?:number[];rental?:Rental;taxiRoute?:boolean}
export const paint={bikes:'#087353',traffic:'#b44813',train:'#087f86',weekend:'#7441aa'}
const providers={lime:['Lime','#3b7300','https://www.li.me/'],bird:['Bird','#253453','https://bird.co/'],dott:['Dott','#154eb2','https://ridedott.com/']}
const status={available:['פנוי','Available'],limited:['מעט מקומות','Almost full'],full:['מלא','Full'],closed:['סגור','Closed'],unknown:['תפוסה לא ידועה','Occupancy unknown']} as const
const time=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jerusalem'})
const xy=({lat,lon}:{lat:number;lon:number})=>({x:toX(lon),z:toZ(lat)})
export function description(p:Pin){
  const expired=!!p.expires && p.expires<Date.now()
  return [expired?pick('אין עדכון זמין','Update unavailable'):p.detail,p.at?pick('דיווח','Reported')+' '+time.format(p.at):''].filter(Boolean).join(' · ')
}
const path=(line:number[][])=>line.flatMap(([lon,lat])=>[toX(lon),toZ(lat)])
const center=(p:number[])=>{const i=Math.floor(p.length/4)*2;return {x:p[i],z:p[i+1]}}
function shape(p:number[]){
  return {...center(p),path:p}
}
const taxiLines=taxiPaths.map(path)
export function sharedTaxi():Pin{
  const xs=taxiLines.flat().filter((_,i)=>i%2===0),zs=taxiLines.flat().filter((_,i)=>i%2===1)
  return {x:(Math.min(...xs)+Math.max(...xs))/2,z:(Math.min(...zs)+Math.max(...zs))/2,
    title:pick('מונית שירות 16','Shared Taxi 16'),mark:'16',color:'#885508',taxiRoute:true,
    detail:pick('כרמלית ↔ אצטדיון וינטר · מסלול בלבד','Carmelit ↔ Winter Stadium · Route only')}
}
const minute=60000
export class Streets {
  bikes=false
  roads=false
  weekend=''
  private mobility?:Mobility
  private traffic?:Traffic
  private data?:Infrastructure
  private next={mobility:0,traffic:0,infrastructure:0}
  private failed=new Set<string>()
  private active=new Set<string>()
  private points:Pin[]=[]
  private lines:Pin[]=[]
  private selection?:Pin
  private last=0
  private nearStop=false
  private hits:{x:number;y:number;pin:Pin}[]=[]
  private v=new THREE.Vector3()
  private models=new Rentals()
  get group(){return this.models.group}
  get infrastructureFailed(){return this.failed.has('infrastructure')}
  loadInfrastructure(){void this.read('infrastructure')}
  get weekendRoutes(){return [...new Set(this.data?.[992]?.map(r=>r[0]))].sort()}
  get bikeStatus(){return this.mobility?.sources}
  get roadStatus(){return this.traffic?.sources}
  setStop(on:boolean){this.nearStop=on}
  select(p?:Pin){this.selection=p}
  status(k:'mobility'|'traffic'){
    const sources=(k==='traffic'?this.roadStatus:this.bikeStatus)?.filter(s=>s.state!=='off')
    if(this.failed.has(k)||sources?.every(s=>s.state==='failed'))return pick('אין חיבור','Offline')
    if(!sources)return pick('טוען','Loading')
    if(sources.some(s=>s.state==='failed'||s.state==='stale'||s.partial))return pick('חלק מהדיווחים חסרים','Some reports unavailable')
    return ''
  }
  private async read(k:keyof Streets['next']){
    if(this.active.has(k)||Date.now()<this.next[k])return
    this.active.add(k);this.next[k]=Date.now()+minute
    try{
      const r=await fetch(k==='infrastructure'?'/data/infrastructure.json?v='+__DATA__:'/api/'+k,{signal:AbortSignal.timeout(13000)})
      if(!r.ok)throw Error('unavailable')
      const data=await r.json()
      if(k==='infrastructure'){
        if(!Array.isArray(data[577]))throw Error('missing paths')
        this.data=data;this.next[k]=Infinity
      }else{
        if(!Array.isArray(data.sources))throw Error('missing status')
        if(k==='mobility')this.mobility=data
        else this.traffic=data
      }
      this.failed.delete(k);this.rebuild()
    }catch{
      this.failed.add(k)
      if(k==='mobility')this.mobility=undefined
      if(k==='traffic')this.traffic=undefined
      this.rebuild()
    }finally{this.active.delete(k)}
  }
  tick(){
    if(this.bikes||this.roads||this.nearStop)void this.read('mobility')
    if(this.roads)void this.read('traffic')
    if(this.bikes||this.roads||this.weekend)void this.read('infrastructure')
  }
  rebuild(){
    const pts:Pin[]=[],lines:Pin[]=[]
    const add=(p:Pin)=>{if(inFrame(p.x,p.z))pts.push(p)}
    const m=this.mobility,t=this.traffic
    if(m&&(this.bikes||this.nearStop)){
      for(const s of m.bikes)if(s.bikes+s.ebikes)add({...xy(s),at:s.at,expires:s.at+10*minute,title:s.name,detail:'Metrofun · '+pick('אופניים','Bikes')+' '+s.bikes+' · '+pick('חשמליים','E-bikes')+' '+s.ebikes,mark:String(s.bikes+s.ebikes),color:paint.bikes})
      for(const r of m.rentals){
        const [brand,color,site]=providers[r.provider]
        const platform=/android/i.test(navigator.userAgent)?'android':/iPhone|iPad|iPod/i.test(navigator.userAgent)?'ios':undefined
        const url=r.provider==='dott'&&r.dottTarget&&platform?'https://go.ridedott.com/vehicles/'+encodeURIComponent(r.dottTarget)+'?platform='+platform:site
        const info=[r.rangeM!=null?pick('טווח','Range')+' '+distance(r.rangeM):'',r.battery!=null?Math.round(r.battery*100)+'%':''].filter(Boolean)
        add({...xy(r),at:r.at,expires:r.at+(r.provider==='dott'?10:5)*minute,title:brand+' · '+(r.kind==='scooter'?pick('קורקינט','Scooter'):pick('אופניים חשמליים','E-bike')),detail:info.join(' · '),mark:brand[0],color,url,rental:r})
      }
    }
    if(m&&(this.roads||this.nearStop))for(const g of m.garages)add({...xy(g),at:g.at,expires:g.at+15*minute,title:pick('חניון ','Parking · ')+g.name,detail:[pick(status[g.status][0],status[g.status][1]),g.rate].filter(Boolean).join(' · '),mark:'P',color:g.status==='available'?paint.bikes:g.status==='unknown'?'#596171':'#b3382e'})
    if(t&&this.roads){
      for(const j of t.jams){
        const color=j.speedKmh<10?'#cb243d':j.speedKmh<22?'#dc610d':'#c88704'
        const speed=Math.round(j.speedKmh)
        const p={...shape(path(j.line)),title:j.street||pick('עומס תנועה','Congestion'),detail:'Waze · '+speed+pick(' קמ״ש',' km/h')+' · '+distance(j.lengthM)+(j.delayS>0?' · +'+minutes(Math.ceil(j.delayS/60)):''),mark:String(speed),color,at:j.at,expires:j.at+5*minute}
        lines.push(p);add(p)
      }
      for(const s of t.incidents)add({...xy(s),at:s.at,expires:s.at+30*minute,title:s.type==='ROAD_CLOSED'?pick('כביש סגור','Road Closed'):s.type==='JAM'?pick('עומס תנועה','Congestion'):pick('סכנה בכביש','Road Hazard'),detail:'Waze · '+s.street,mark:s.type==='ROAD_CLOSED'?'×':'!',color:'#ba293e'})
      for(const w of t.works){
        const p={...shape(path(w.line)),title:pick('עבודות בדרך','Scheduled Works'),detail:[w.street,w.work,w.lanes,w.start+' – '+w.end,w.from+' – '+w.to].filter(Boolean).join(' · '),color:'#ad5706',mark:'⚒'}
        lines.push(p);add(p)
      }
    }
    const layer=(id:number,title:string,color:string,mark:string)=>{
      for(const [name,...coords] of this.data?.[id]??[]){
        if(id>=992&&id<=993&&name!==this.weekend)continue
        const p={...shape(coords),title,detail:name,mark,color}
        if(coords.length>2)lines.push(p)
        if(coords.length===2||id===860||id===870||id===995)add(p)
      }
    }
    if(this.bikes){
      layer(577,pick('שביל אופניים','Cycle Path'),'#0b936d','')
      layer(860,pick('חניית קורקינטים','Scooter Parking'),'#426366','P')
      layer(870,pick('הגבלת חניה','Parking Restriction'),'#9e4459','×')
      layer(995,pick('הגבלת רכיבה','Riding Restriction'),'#a2531b','!')
    }
    if(this.roads){
      layer(602,pick('חניית אוטותל','AutoTel Parking'),'#335d87','A')
      layer(691,pick('תחנת מוניות','Taxi Stand'),'#876807','T')
    }
    if(this.weekend){
      layer(992,pick('נעים בסופ״ש','Weekend Route'),paint.weekend,'')
      layer(993,pick('תחנת סופ״ש','Weekend Stop'),paint.weekend,this.weekend)
    }
    if(this.selection?.taxiRoute)for(const coords of taxiLines)lines.push({...this.selection,...shape(coords)})
    this.points=pts.filter(p=>!p.expires||p.expires>Date.now())
    this.points.sort((a,b)=>Number(!!b.path)-Number(!!a.path)||Number(!!b.rental)-Number(!!a.rental))
    this.lines=lines
    this.last=0
  }
  nearby(x:number,z:number){
    return this.points.filter(p=>p.at&&!p.path&&(p.rental||p.mark==='P'||p.color===paint.bikes)&&(!p.expires||p.expires>Date.now())&&Math.abs(p.x-x)<400&&Math.hypot(p.x-x,p.z-z)<400)
      .map(p=>({p,d:Math.hypot(p.x-x,p.z-z)})).sort((a,b)=>a.d-b.d)
  }
  pick(x:number,y:number){
    return this.hits.find(p=>Math.hypot(p.x-x,p.y-y)<17)?.pin
  }
  draw(g:CanvasRenderingContext2D,cam:THREE.Camera,mpp:number,target:THREE.Vector3,room:(a:number,b:number,c:number,d:number)=>boolean){
    this.hits.length=0
    const now=Date.now(),near=mpp<.38
    const project=(x:number,z:number)=>this.v.set(x,.35,z).project(cam)
    const w=innerWidth,h=innerHeight
    g.globalCompositeOperation='destination-over'
    for(const l of this.lines){
      if(!l.path||l.expires&&l.expires<now||!l.mark&&l.color!==paint.weekend&&mpp>2||l.mark==='×'&&mpp>.24||l.mark==='!'&&mpp>.24)continue
      if(Math.hypot(l.x-target.x,l.z-target.z)>Math.max(w,h)*mpp*3+1500&&l.color!==paint.weekend)continue
      g.beginPath()
      let started=false
      for(let i=0;i<l.path.length;i+=2){
        const p=project(l.path[i],l.path[i+1])
        if(p.z>1||p.z< -1){started=false;continue}
        const x=(p.x+1)*w/2,y=(1-p.y)*h/2
        if(started)g.lineTo(x,y);else g.moveTo(x,y)
        started=true
      }
      g.strokeStyle=l.taxiRoute?'#eea41b':l.color;g.globalAlpha=l.mark==='⚒'?.65:.8;g.lineWidth=l.at||l.taxiRoute?5:l.color===paint.weekend?4:2
      if(l.mark==='⚒')g.setLineDash([5,4])
      g.stroke();g.setLineDash([]);g.globalAlpha=1
    }
    g.globalCompositeOperation='source-over'
    const occupied=new Set<number>()
    const show=(p:Pin,selected=false)=>{
      if(p.expires&&p.expires<now)return
      if(!selected){
        if(p.rental&&!this.bikes||p.color===paint.bikes&&!this.bikes&&p.mark!=='P'||p.mark==='P'&&p.at&&!this.roads)return
        if(!p.at&&!p.path?.length)return
        if(!p.at&&p.path?.length!==2&&p.mark!=='⚒'&&mpp>.2)return
        if(!p.at&&p.mark!=='⚒'&&p.color!==paint.weekend&&!near)return
        if(p.rental&&mpp>1.7||mpp>5&&!p.path)return
      }
      const q=project(p.x,p.z)
      if(Math.abs(q.x)>1||Math.abs(q.y)>1||q.z>1||q.z< -1)return
      const x=(1+q.x)*w/2,y=(1-q.y)*h/2
      const cell=Math.floor(x/56)*10000+Math.floor(y/56)
      if(!selected&&!near&&occupied.has(cell))return
      const radius=selected?16:p.mark.length>2?15:near?12:p.rental||p.color===paint.bikes?6:10
      if(!room(x-radius-5,y-radius-5,x+radius+5,y+radius+5)&&!selected)return
      occupied.add(cell)
      g.beginPath();g.arc(x,y,radius,0,Math.PI*2);g.fillStyle=p.color;g.fill();g.strokeStyle='#fff';g.lineWidth=selected?3:1.7;g.stroke()
      g.fillStyle='#fff';g.font='600 12px "IBM Plex Sans Hebrew",sans-serif';if(radius>=10)g.fillText(p.mark,x,y+.5)
      this.hits.push({x,y,pin:p})
    }
    if(this.selection&&!this.selection.taxiRoute)show(this.selection,true)
    for(const p of this.points){
      if(this.hits.length>100)break
      show(p)
    }
    if(now-this.last>250||this.models.moved(target)){
      this.last=now;this.models.update(this.bikes&&mpp<.18?this.points:[],target)
    }
  }
}

/** Actual parked locations. Orientation is illustrative because GBFS supplies no bearing. */
class Rentals {
  group=new THREE.Group()
  private last=new THREE.Vector3(Infinity,0,Infinity)
  private parts:THREE.InstancedMesh[]=[]
  moved(t:THREE.Vector3){return this.last.distanceToSquared(t)>400}
  update(points:Pin[],target:THREE.Vector3){
    this.last.copy(target)
    this.group.visible=!!points.length
    if(!points.length)return
    if(!this.parts.length){
      for(const g of [new THREE.BoxGeometry(1,1,1),new THREE.TorusGeometry(1,.19,5,14)]){
        const mesh=new THREE.InstancedMesh(g,new THREE.MeshStandardMaterial({roughness:.7}),2400)
        mesh.frustumCulled=false;this.parts.push(mesh);this.group.add(mesh)
      }
    }
    const o=new THREE.Object3D(),c=new THREE.Color()
    for(const m of this.parts)m.count=0
    const add=(i:number,x:number,y:number,z:number,w:number,h:number,d:number,color:string,angle=0)=>{
      const m=this.parts[i];o.position.set(x,y,z);o.scale.set(w,h,d);o.rotation.z=angle;o.updateMatrix()
      m.setMatrixAt(m.count,o.matrix);m.setColorAt(m.count++,c.set(color))
    }
    for(const p of points){
      if(!p.rental||(p.expires??0)<Date.now()||Math.hypot(p.x-target.x,p.z-target.z)>200)continue
      const {x,z}=p,bike=p.rental.kind==='ebike',r=bike?.31:.12,color={lime:'#98db2b',bird:'#f2f2ef',dott:'#1768cc'}[p.rental.provider]
      for(const side of [-.5,.5])add(1,x+side,r,z,r,r,.22,'#282930')
      add(0,x,r+.04,z,.94,.09,.12,color)
      add(0,x+.42,.65,z,.07,1.03,.07,color,.12)
      add(0,x+.36,1.16,z,.075,.06,.51,'#262b32')
      if(bike){
        add(0,x-.23,.64,z,.07,.61,.07,color,.26);add(0,x-.31,.94,z,.27,.06,.16,'#22242c')
        add(0,x+.05,.75,z,.7,.07,.08,color,-.24)
      }
      if(this.parts[0].count>=2394)break
    }
    for(const m of this.parts){m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;m.updateMatrixWorld(true)}
  }
}
