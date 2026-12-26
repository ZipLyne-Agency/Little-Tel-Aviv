import {lang,pick} from './i18n.ts'
import './scenes.css'

const labels = {
  platform:['רציף','Platform'], seat:['מושב','Seat'], cycle:['עד הלילה','Dusk'], tour:['סיור בעיר','City tour'], director:['רגעים בעיר','City highlights'], beach:['על החוף','Beach'], person:['יום בחיים','Follow a local'],
  walk:['הליכה','Walk'], driver:['תא הנהג','Driver'], passenger:['נוסע','Passenger'], ride:['מעקב','Follow'],
  light:['שעת היום','Sunlight'], weather:['מזג אוויר','Weather'], freeze:['עצירת הזמן','Freeze time'], sound:['צלילים','Sound'],
  history:['ציר הזמן','Time travel'], landmark:['מבנים','Landmarks'], block:['דגם שכונה','Diorama'], layers:['שכבות','City layers'],
  flight:['טיסה','Airplane'], match:['בלומפילד','Match night'], marathon:['מרתון','Marathon'], holiday:['זיקוקים','Fireworks'],
  tilt:['הטיית המכשיר','Tilt view'], ar:['מציאות רבודה','View in AR'], map:['מפה','Map'], next:['הבא','Next'], previous:['הקודם','Previous'],
  roof:['תצפית','Rooftop'], resume:['המשך','Resume'], reset:['איפוס','Reset'], play:['הפעלה','Play'], pause:['עצירה','Pause'],
  replay:['יום בעיר','A day in motion'], board:['עלייה לקו','Board'], exit:['יציאה','Exit'], menu:['חוויות','Explore'],
  live:['עכשיו','Now'],clear:['בהיר','Clear'],rain:['גשם','Rain'],storm:['סערה','Storm'],day:['יום','Day'],sunset:['שקיעה','Sunset'],night:['לילה','Night']
} as const
export type Action = keyof typeof labels
const sections: [string,string,Action[]][]=[
  ['מסביב לעיר','Around town',['director','person','walk','flight']],
  ['נסיעה בקו פעיל','On board',['ride','passenger','platform']],
  ['האווירה','Atmosphere',['light','freeze','sound','tilt','replay']],
  ['אדריכלות','Architecture',['history','landmark','block','layers','ar']],
  ['אירועים בהדמיה','Staged events',['match','marathon','holiday']]
]
export const title = (key:Action) => pick(labels[key][0],labels[key][1])
const glyph = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5" stroke-linejoin="round" stroke-linecap="round"/></svg>'
const postcards = {
  tour: '<path fill="#16496b" d="M0 51h19V22h10v29h7V12h11v39h6V28h12v23h15v9H0z"/><path fill="#fff4c6" d="M39 15h2v33h-2zM22 26h4v16h-4zM56 34h6v3h-6zm0 6h6v3h-6z"/><circle cx="63" cy="14" r="9" fill="#ffe8a9"/>',
  beach:'<path fill="#ffdb9e" d="M0 41L80 28v32H0z"/><path stroke="#8c5b39" stroke-width="2" d="M38 50l5-24"/><path fill="#ff4742" d="M19 26q25-34 46 8z"/><path fill="#fff7de" d="M33 28q4-12 12-15l5 18z"/><path stroke="#fff" fill="none" d="M0 37l27-5M8 27l10-2"/>',
  driver:'<path fill="#d5364d" d="M19 51V18q0-7 8-7h26q8 0 8 7v33z"/><path fill="#192f49" d="M22 21h36v19H22z"/><path stroke="#fff" stroke-width="3" d="M24 45h6m20 0h6M33 16h14"/><path stroke="#294563" stroke-width="3" d="M31 51l-7 9m25-9 7 9"/>',
  weather:'<path fill="#edf6ff" d="M20 34a9 9 0 1 1 4-17 15 15 0 0 1 29 2 8 8 0 1 1 5 15z"/><path fill="#ffcc43" d="M40 26l-9 16h8l-3 13 15-20h-8l5-9z"/><path stroke="#9de2ff" stroke-width="3" d="M24 39l-5 8m39-8-5 8"/>'
}
const featured = (Object.keys(postcards) as (keyof typeof postcards)[]).map(k=>({k,icon:'<svg aria-hidden="true" viewBox="0 0 80 60">'+postcards[k]+'</svg>'}))
const button=(k:Action,active=false)=>'<button type="button" data-act="'+k+'"'+(active?' aria-pressed="true"':'')+'>'+title(k)+'</button>'
export class Scenes {
  root=document.createElement('div')
  dialog=document.createElement('dialog')
  private tab=document.createElement('button')
  private last=''
  action:(k:Action)=>void=()=>{}
  slide:(x:number)=>void=()=>{}
  constructor() {
    this.root.id='scene'; this.dialog.id='gallery'; this.tab.id='explore'; this.tab.className='card'
    document.body.append(this.tab,this.root,this.dialog)
    this.tab.onclick=()=>this.action('menu')
    this.dialog.addEventListener('click',e=>{ if(e.target===this.dialog)this.dialog.close() })
    for(const el of [this.root,this.dialog]) el.addEventListener('click',e=>{
      const key=(e.target as Element).closest('button')?.dataset.act as Action|undefined
      if(!key)return
      this.dialog.close()
      this.action(key)
    })
    this.root.addEventListener('input',e=>this.slide(+(e.target as HTMLInputElement).value))
    this.translate()
    new MutationObserver(()=>this.translate()).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
  }
  private translate() { this.tab.innerHTML=glyph+title('menu') }
  open(active:Action[],ar:boolean,tilt:boolean) {
    const heading=pick('תל אביב הקטנה','Little Tel Aviv')
    this.dialog.setAttribute('aria-label',heading)
    this.dialog.innerHTML='<section><header><strong>'+heading+'</strong><button aria-label="'+pick('סגירה','Close')+'" data-act="exit">×</button></header><div class="choices">'+
      '<div class="postcards">'+featured.map(({k,icon})=>'<button data-act="'+k+'">'+icon+title(k)+'</button>').join('')+'</div>'+
      sections.map(([he,en,items])=>'<h3>'+pick(he,en)+'</h3><div>'+items.filter(k=>(ar||k!=='ar')&&(tilt||k!=='tilt')).map(k=>button(k==='freeze'&&active.includes(k)?'resume':k,active.includes(k))).join('')+'</div>').join('')+
      '<p>'+pick('התחבורה הציבורית מבוססת על דיווחים בעיכוב של כשתי דקות. האנשים והמכוניות הם הדמיה.','Buses and trains follow reports about two minutes behind. People and cars are simulated.')+'</p></div></section>'
    this.dialog.showModal()
    this.dialog.scrollTop=0
  }
  panel(k:Action|undefined,items:Action[]=[],range?:[number,number,number,number],active?:Action) {
    const signature=[lang,k,...items,active].join('/')
    if(this.last===signature)return
    this.last=signature
    document.documentElement.toggleAttribute('data-scene',!!k)
    this.root.hidden=!k
    if(!k){ this.root.replaceChildren(); return }
    this.root.innerHTML='<div class="sceneTop card">'+button('map')+'<div><strong></strong><small></small></div></div>'+
      (items.length||range?'<div class="card sceneActions">'+(range?'<input type="range" dir="ltr" aria-label="'+title(k)+'" min="'+range[0]+'" max="'+range[1]+'" step="'+range[2]+'" value="'+range[3]+'">':'')+
      '<div>'+items.map(i=>button(i,i===active)).join('')+'</div></div>':'')
  }
  caption(name:string,detail:string) {
    const a=this.root.querySelector('strong'),b=this.root.querySelector('small')
    if(a&&a.textContent!==name)a.textContent=name
    if(b&&b.textContent!==detail)b.textContent=detail
  }
  replayState(playing:boolean){
    const b=this.root.querySelector<HTMLButtonElement>('button[data-act="play"],button[data-act="pause"]')
    if(b){const key=playing?'pause':'play';b.dataset.act=key;b.textContent=title(key)}
  }
  progress(n:number) {
    const input=this.root.querySelector('input')
    if(input&&!input.matches(':active'))input.value=String(n)
  }
}
