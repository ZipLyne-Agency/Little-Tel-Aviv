import type {Vehicle} from './live.ts'
import type {Route} from './shared/routes.ts'

/** Only adjacent observations of one journey can describe motion. */
export class Day {
  private step=60
  private samples?:number[][][]
  private pending?:Promise<void>
  readonly byId=new Map<string,Vehicle>()
  private current=-1
  private trips:Vehicle[]=[]
  get ready(){return !!this.samples}
  load(){
    if(this.samples)return Promise.resolve()
    return this.pending??=this.download().finally(()=>this.pending=undefined)
  }
  private async download(){
    const r=await fetch('/data/archive.json?v='+(typeof __DATA__==='undefined'?'':__DATA__),{signal:AbortSignal.timeout(12000)})
    if(!r.ok)throw Error('archive')
    const data=await r.json()
    // Legacy hourly recordings have no trip IDs and can only be shown as snapshots.
    const frames:number[][][]=Array.isArray(data)?data:data?.frames
    const step=Array.isArray(data)?60:data?.step
    if(!Number.isInteger(step)||step<1||step>60||!Array.isArray(frames)||frames.length*step!==1440||
       !frames.every(frame=>Array.isArray(frame)&&frame.length<=10000&&frame.every(row=>Array.isArray(row)&&row.length===(step===60?2:3)&&row.every(Number.isFinite))))throw Error('Invalid day archive')
    this.step=step
    this.samples=frames
  }
  vehicles(routes:Map<number,Route>,hour:number) {
    if(!this.samples)return this.trips
    // Converting 04:05 to fractional hours and back can land just below frame 49.
    const frame=Math.max(0,Math.min(this.samples.length-1,Math.round(hour*3600000)/(60000*this.step))),n=Math.floor(frame)
    if(n!==this.current){
      this.current=n;this.trips=[];this.byId.clear()
      const next=new Map((this.samples[n+1]??[]).map(row=>[row[2],row]))
      for(const [key,s,trip] of this.samples[n]){
        const route=routes.get(key)
        if(!route)continue
        const match=trip===undefined?undefined:next.get(trip)
        const end=match && match[0]===key && match[1]>=s && match[1]-s<=this.step*60*(route.rail?50:32)?match[1]:s
        const v:Vehicle={route,s,id:'archive'+(trip??n+'/'+this.trips.length),x:0,y:0,z:0,a:0,lag:0,alpha:1,body:[],side:0,speed:(end-s)/(60*this.step),hit:false,hid:false,fixes:[n,s,n+1,end],seen:1,moved:0,out:false}
        this.trips.push(v);this.byId.set(v.id,v)
      }
    }
    for(const v of this.trips){
      v.s=v.fixes[1]+(frame-n)*(v.fixes[3]-v.fixes[1])
      v.route.line.sample(v.s,v)
    }
    return this.trips
  }
}
