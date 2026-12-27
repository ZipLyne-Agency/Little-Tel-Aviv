import {description,sharedTaxi,type Streets,type Pin} from './streets.ts'
import {analyzeTransit,type ServiceCalendar} from './transit-analysis.ts'
import {distance, age, agency, away, count, delay, lang, minutes, onMap, pick, setLang, t, toward } from './i18n.ts'
import type { LiveFeed, Vehicle } from './live.ts'
import type { RawStop, Route } from './shared/routes.ts'
import type { Station } from './overlay.ts'

type Network='gaps'|'busy'|'weekend'|'rail'
export type Pick = {kind:'network';tab:Network}|{kind:'street';pin:Pin}|{ kind: 'vehicle'; id: string; /** Filled in when opened, to notice a vehicle starting another route. */ route?: number } | { kind: 'route'; id: number } | { kind: 'stop'; stops: number[] }
export interface Host { select(p: Pick | undefined): void; near(): void; follow(on: boolean): void; following(): boolean; north(): void; language(): void; filter(buses:boolean,trains:boolean):void; layers:Streets; replay():Promise<void>; cabin(id:string,mode:'driver'|'passenger'):void; /** The best vehicle for a first ride. */ ride(): Pick | undefined }

const ICON = {
  rail:'<rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 10h14M8 17l-3 4m11-4 3 4M9 14h.2M15 14h.2"/>',
  bikes:'<circle cx="5.5" cy="16" r="4"/><circle cx="18.5" cy="16" r="4"/><path d="M5.5 16 10 8h6l-4 8H5.5M19 16l-4-12h-3M8 5h3"/>',
  roads:'<path d="m3 21 5-18m13 18L16 3M12 5v3m0 4v6"/>',
  replay:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', back: '<path d="m9 5 7 7-7 7"/>',
  bus: '<rect x="5" y="4" width="14" height="13" rx="3"/><path d="M5 11h14M8 17v2.5M16 17v2.5"/>', follow: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>', whole: '<path d="M3 12h18"/><circle cx="8" cy="12" r="2.4"/><circle cx="16" cy="12" r="2.4"/>',
  near: '<path d="M20 4 4 10.6l6.8 2.6L13.4 20z"/>', north: '<path d="M12 3 7 20l5-3.6L17 20z"/>',
}
const icon = (k: keyof typeof ICON) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
const norm = (s: string) => s.toLowerCase().replace(/["'׳״`’\-/,.]/g, ' ').replace(/\s+/g, ' ').trim()
const clock = (s: number) => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' })
const badge = (r: Route) => `<b class="badge${r.agency===2?' mainline':r.rail ? ' rail' : ''}">${esc(r.short)}</b>`

export class Ui {
  private readonly root: HTMLElement
  private readonly host: Host
  private readonly feed: LiveFeed
  private readonly stops: RawStop[]
  private readonly stations: Station[]
  /** Routes calling at each stop. */
  private readonly calls = new Map<number, { route: Route; s: number }[]>()
  private readonly keys: string[]
  private stack: Pick[] = []
  private busesOn = true
  private trainsOn = true
  private calendar?:ServiceCalendar
  private use:Record<string,number[]>={}
  private analysis?:ReturnType<typeof analyzeTransit>
  private analysisAt=-Infinity
  private analyzedRevision=-1
  private nearby:Pin[]=[]
  private dataLoaded=false
  private async loadData(){
    if(this.dataLoaded)return
    this.dataLoaded=true
    const read=async (file:string)=>{
      const r=await fetch('/data/'+file+'.json?v='+__DATA__,{signal:AbortSignal.timeout(15000)})
      if(!r.ok)throw Error(file)
      return r.json()
    }
    const [calendar,use]=await Promise.allSettled([read('service-calendar'),read('ridership')])
    if(calendar.status==='fulfilled'&&calendar.value?.routes)this.calendar=calendar.value
    if(use.status==='fulfilled'&&use.value)this.use=use.value
    this.analysisAt=-Infinity
    if(!this.calendar||!Object.keys(this.use).length)this.dataLoaded=false
    this.refresh()
  }
  private get stats(){
    if(!this.analysis||this.analyzedRevision!==this.feed.revision||performance.now()-this.analysisAt>12000){
      this.analyzedRevision=this.feed.revision
      this.analysisAt=performance.now()
      this.analysis=analyzeTransit(this.feed,this.stops,this.calendar)
    }
    return this.analysis
  }
  private toastTimer = 0
  private rowKeys = ''
  private said = ''

  constructor(root: HTMLElement, feed: LiveFeed, stops: RawStop[], stations: Station[], host: Host) {
    this.root = root; this.host = host; this.feed = feed; this.stops = stops; this.stations = stations
    for (const r of feed.routes.values()) for (const c of r.stops) { let l = this.calls.get(c.stop); if (!l) this.calls.set(c.stop, l = []); l.push({ route: r, s: c.s }) }
    this.keys = stops.map(s => norm(`${s[1]} ${s[2]} ${s[0]}`))
    this.build()
    setInterval(() => this.refresh(), 1000)
    window.addEventListener('keydown', e => { if (e.key === 'Escape') this.begin() })
    // An open phone keyboard covers the end of the results: that much more to scroll.
    const seen = window.visualViewport, room = () => root.style.setProperty('--keys', `${seen ? Math.max(0, Math.round(innerHeight - seen.height - seen.offsetTop)) : 0}px`)
    seen?.addEventListener('resize', room); seen?.addEventListener('scroll', room)
  }
  private $<T extends HTMLElement = HTMLElement>(q: string) { return this.root.querySelector<T>(q)! }
  get current() { return this.stack.at(-1) }

  /** The first visit opens on what this is; any choice or tap on the map puts it away for good. */
  private get welcome() { return document.documentElement.hasAttribute('data-welcome') }
  begin() {
    if (!this.welcome) return
    document.documentElement.removeAttribute('data-welcome')
    try { localStorage.setItem('welcomed', '1') } catch { /* Shown again next time. */ }
  }
  private readonly card = document.querySelector<HTMLElement>('#welcome')!
  private greet() {
    const w = <T extends HTMLElement>(q: string) => this.card.querySelector<T>(q)!
    const talk = w<HTMLButtonElement>('.lang'), look = w<HTMLButtonElement>('.look'), go = w<HTMLButtonElement>('.go')
    talk.disabled = look.disabled = false
    talk.onclick = () => this.speak(); look.onclick = () => this.begin()
    go.onclick = () => { const p = this.host.ride(); if (p) this.open(p) }
  }
  private speak() { setLang(lang === 'he' ? 'en' : 'he'); this.build(); this.show(); this.host.language() }

  private build() {
    document.querySelector<HTMLAnchorElement>('#studio')!.href = `https://ziplyne.agency${lang === 'he' ? '/he' : ''}`
    this.greet()
    const query = this.root.querySelector('input')?.value ?? ''
    document.title = pick('תל אביב הקטנה', 'Little Tel Aviv')
    this.root.innerHTML = `
<section class="side">
  <div class="card home"><div class="brand"><b>${pick('<i>תל אביב</i> הקטנה', 'Little <i>Tel Aviv</i>')}</b><button class="soft lang" lang="${lang === 'he' ? 'en' : 'he'}">${t('other')}</button></div><p class="tag">${t('tag')}</p>
    <label class="find">${icon('search')}<input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="${t('search')}" aria-label="${t('search')}"><button class="clear" hidden aria-label="${t('clear')}">${icon('close')}</button></label>
    <div class="results" hidden><div class="list"></div></div>
    <div class="more-home">
      <div class="filters">${([
        ['bus',t('buses'),this.busesOn],['rail',t('trains'),this.trainsOn],
        ['bikes',pick('אופניים וקורקינטים','Bikes & Scooters'),this.host.layers.bikes],
        ['roads',pick('תנועה','Traffic'),this.host.layers.roads]
      ] as const).map(([key,label,on])=>`<button class="layer ${key}" aria-pressed="${on}" data-layer="${key}">${icon(key)}<span>${label}</span><em class="n-${key}"></em></button>`).join('')}</div>
      <button class="soft weekend-off" hidden></button><div class="street-status" hidden></div>
      <div class="foot"><button class="network">${pick('מצב הקווים','Service')}</button><button class="replay">${icon('replay')}${pick('שחזור','Replay')}</button><button class="about">${t('about')}</button></div></div>
  </div>
  <article class="card panel" hidden><header></header><div class="list"></div></article>
</section>
<div class="dock card"><button class="near">${icon('near')}${t('near')}</button><time></time><span class="status" role="status"><i></i><span></span></span><button class="icon compass" aria-label="${t('north')}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 2.5v3.6" stroke-width="3"/><path d="M9.4 16V9.6l5.2 6.4V9.6"/></svg></button></div>
<div class="toast" role="status" hidden></div>
<dialog><header><h2>${t('about')}</h2><button class="icon" aria-label="${t('close')}">${icon('close')}</button></header><p class="source">${t('source')}</p><div class="list credits"></div></dialog>`
    const input = this.$<HTMLInputElement>('input'), clear = this.$('.clear')
    input.value = query; clear.hidden = !query
    input.oninput = () => { clear.hidden = !input.value; this.search(input.value) }
    input.onfocus = () => { if (input.value) this.search(input.value) }
    input.onkeydown = e => {
      if (e.key === 'Escape') { this.closeSearch(); input.blur() }
      if (e.key === 'Enter') this.$('.results button')?.click()
    }
    clear.onclick = () => { input.value = ''; clear.hidden = true; this.closeSearch(); this.show(); input.focus() }
    this.$('.lang').onclick = () => { const open = !this.$('.results').hidden; this.speak(); if (open) this.search(this.$<HTMLInputElement>('input').value) }
    for(const b of this.root.querySelectorAll<HTMLButtonElement>('[data-layer]'))b.onclick=()=>{
      const k=b.dataset.layer!,on=b.getAttribute('aria-pressed')!=='true'
      b.setAttribute('aria-pressed',String(on))
      if(k==='rail')this.trainsOn=on
      else if(k==='bus')this.busesOn=on
      else if(k==='bikes')this.host.layers.bikes=on
      else this.host.layers.roads=on
      this.host.filter(this.busesOn,this.trainsOn)
      this.host.layers.rebuild()
      this.refresh()
    }
    this.$('.near').onclick = () => this.host.near()
    this.$('.network').onclick=()=>this.open({kind:'network',tab:'rail'})
    const replay=this.$<HTMLButtonElement>('.replay')
    replay.onclick=async()=>{
      const text=replay.innerHTML
      replay.disabled=true;replay.textContent=t('loading')
      try{await this.host.replay()}catch{this.toast(pick('השחזור לא זמין כרגע','Replay unavailable'))}
      finally{replay.disabled=false;replay.innerHTML=text}
    }
    this.$('.compass').onclick = () => this.host.north()
    const dialog = this.$<HTMLDialogElement>('dialog')
    this.$('.about').onclick = () => dialog.showModal()
    this.$('dialog .icon').onclick = () => dialog.close()
    dialog.onclick = e => { if (e.target === dialog) dialog.close() }
    this.$('.credits').innerHTML = ([
      ['משרד התחבורה', 'Ministry of Transport', 'https://www.gov.il/he/departments/general/gtfs_general_transit_feed_specifications'],
      ['הסדנא לידע ציבורי, אוטובוס פתוח', 'Hasadna Open Bus', 'https://open-bus-stride-api.hasadna.org.il/'],
      ['עיריית תל אביב-יפו', 'Tel Aviv-Yafo Municipality', 'https://gisn.tel-aviv.gov.il/iview2js4/index.aspx'],
      ['© תורמי OpenStreetMap', '© OpenStreetMap Contributors', 'https://www.openstreetmap.org/copyright'],
      ['Overture Maps Foundation', 'Overture Maps Foundation', 'https://docs.overturemaps.org/attribution/'],
      ['עצים: Meta ו-World Resources Institute, צילום © Vantor', 'Trees: Meta and World Resources Institute, Imagery © Vantor', 'https://registry.opendata.aws/dataforgood-fb-forests/'],
      ['מזג אוויר · NOAA','Weather · NOAA Aviation Weather','https://aviationweather.gov/'],
      ['מטוסים · ADSB.lol (ODbL)','Aircraft · ADSB.lol (ODbL)','https://www.adsb.lol/docs/privacy-license'],
      ['בהשראת Subwaze', 'Inspired by Subwaze', 'https://subwaze.io'],
    ]).map(([he, en, url]) => `<a class="item" href="${url}" target="_blank" rel="noopener"><span>${pick(he, en)}</span></a>`).join('')
    for (const l of this.root.querySelectorAll<HTMLElement>('.list')) l.onscroll = () => this.edge(l)
    this.grip()
    this.refresh()
  }
  /** Fades the lower edge only while there is more to scroll to. */
  private edge(l: HTMLElement) { l.classList.toggle('more', l.scrollHeight - l.clientHeight - l.scrollTop > 6) }
  /** On phones the sheet's header drags it taller, back down, and away. */
  private grip() {
    const panel = this.$('.panel'), head = this.$('.panel header')
    let y = 0
    head.onpointerdown = e => { y = e.clientY; if (innerWidth <= 720 && !(e.target as Element).closest('button')) head.setPointerCapture(e.pointerId) }
    head.onpointerup = e => {
      const d = e.clientY - y
      if (!head.hasPointerCapture(e.pointerId) || Math.abs(d) < 24) return
      if (d < 0) panel.classList.add('tall'); else if (panel.classList.contains('tall')) panel.classList.remove('tall'); else this.open(undefined)
      this.edge(this.$('.panel .list'))
    }
  }

  /** Opens a pick. From inside the panel it stacks, so the first button goes back. */
  open(p: Pick | undefined, deeper = false) {
    this.begin()
    if(p?.kind==='network')this.host.layers.loadInfrastructure()
    if(p && p.kind!=='street')void this.loadData()
    if(p?.kind==='vehicle'||p?.kind==='route'){
      const r=p.kind==='vehicle'?this.feed.vehicles.get(p.id)?.route:this.feed.routes.get(p.id)
      if(r){
        if(r.rail)this.trainsOn=true;else this.busesOn=true
        this.host.filter(this.busesOn,this.trainsOn)
        this.$(r.rail?'.layer.rail':'.layer.bus').setAttribute('aria-pressed','true')
      }
    }
    if (p?.kind === 'vehicle') p = { ...p, route: this.feed.vehicles.get(p.id)?.route.id }
    this.stack = p ? (deeper ? [...this.stack, p] : [p]) : []
    if (!p) this.$('.panel').classList.remove('tall')
    this.closeSearch(); this.show(); this.host.select(p)
  }
  private back() { this.stack.pop(); this.show(); this.host.select(this.current) }
  private closeSearch() { this.$('.results').hidden = true; this.$('.more-home').hidden = false }

  toast(s: string) {
    const e = this.$('.toast'); e.textContent = s; e.hidden = false
    clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => { e.hidden = true }, 3500)
  }
  heading(rad: number) {
    (this.$('.compass').firstElementChild as HTMLElement).style.transform = `rotate(${rad}rad)`
  }

  // Search

  private search(q: string) {
    const card = this.$('.results'), box = card.firstElementChild as HTMLElement, n = norm(q)
    if (!n) { this.closeSearch(); this.show(); return }
    this.$('.more-home').hidden = true
    const live = new Map<number, number>()
    for (const v of this.feed.vehicles.values()) live.set(v.route.id, (live.get(v.route.id) ?? 0) + 1)
    const lines = new Map<string, { r: Route; n: number; rank: number }>()
    for (const r of this.feed.routes.values()) {
      const short = norm(r.short), dest = norm(r.dest.join(' ')), red = r.rail && norm(r.agency===2?'רכבת ישראל israel railways':'הקו האדום red line').includes(n)
      const rank = red ? 0 : short === n ? 1 : short.startsWith(n) ? 2 : n.length > 1 && (dest.includes(n) || `${short} ${dest}`.startsWith(n)) ? 3 : 9
      if (rank === 9) continue
      const k = `${r.short}|${r.agency}|${r.dest[0]}`, c = live.get(r.id) ?? 0, old = lines.get(k)
      if (!old || c > old.n) lines.set(k, { r, n: c, rank: Math.min(rank, old?.rank ?? 9) })
    }
    const top = [...lines.values()].sort((a, b) => a.rank - b.rank || Number(b.r.rail) - Number(a.r.rail) || b.n - a.n || a.r.short.localeCompare(b.r.short, undefined, { numeric: true })).slice(0, 12)
    const st = this.stations.filter(s => norm(`${s.he} ${s.en}`).includes(n)).slice(0, 5), inStation = new Set(st.flatMap(s => s.stops)), found: number[] = []
    if (n.length > 1) for (const starts of [true, false]) for (let i = 0; i < this.keys.length && found.length < 15; i++) if (!inStation.has(i) && this.calls.has(i) && (this.keys[i].startsWith(n) || this.stops[i][0] === n) === starts && this.keys[i].includes(n)) found.push(i)
    const row = (data: string, inner: string) => `<button class="item" ${data}>${inner}</button>`
    box.innerHTML = (top.length ? `<h3>${t('lines')}</h3>${top.map(l => row(`data-r="${l.r.id}"`, `${badge(l.r)}<span>${esc(pick(...l.r.dest))}</span><em>${agency(l.r.agency)}</em>`)).join('')}` : '')
      + (st.length || found.length ? `<h3>${t('stops')}</h3>${st.map(s => row(`data-s="${s.stops}"`, `<i class="dot rail"></i><span>${esc(pick(s.he, s.en))}</span><em>${s.heavy?agency(2):t('redLine')}</em>`)).join('')}${found.map(i => row(`data-s="${i}"`, `<i class="dot"></i><span>${esc(pick(this.stops[i][1], this.stops[i][2]))}${this.facing(i, found)}</span><em>${this.stops[i][0]}</em>`)).join('')}` : '')
      + (n.length>=2&&'מונית שירות 16 מוניות שירות shared taxi 16 sherut 16'.includes(n)
        ? row('data-taxi','<b class="badge" style="background:#885508">16</b><span>'+sharedTaxi().title+'</span><em>'+pick('מסלול','Route')+'</em>'):'')
      || `<p class="empty">${t('none')}</p>`
    card.hidden = false; box.scrollTop = 0; this.edge(box)
    this.wire(box, false)
  }
  /** Stops that share a name are told apart by where their buses go next. */
  private facing(i: number, among: number[]) {
    if (!among.some(j => j !== i && this.stops[j][1] === this.stops[i][1])) return ''
    const n = new Map<number, number>()
    for (const { route: r } of this.calls.get(i) ?? []) { const next = r.stops[r.stops.findIndex(c => c.stop === i) + 1]; if (next) n.set(next.stop, (n.get(next.stop) ?? 0) + 1) }
    const top = [...n].sort((a, b) => b[1] - a[1])[0]
    return top ? `<small>${esc(toward(pick(this.stops[top[0]][1], this.stops[top[0]][2])))}</small>` : ''
  }
  private wire(box: HTMLElement, deeper: boolean) {
    for (const b of box.querySelectorAll<HTMLElement>('button.item')) b.onclick = () => {
      const { r, s, v, pin } = b.dataset
      if(b.dataset.week)return
      if(pin!==undefined){this.open({kind:'street',pin:this.nearby[+pin]},true);return}
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
      if(b.hasAttribute('data-taxi')){this.open({kind:'street',pin:sharedTaxi()});return}
      this.open(v ? { kind: 'vehicle', id: v } : r ? { kind: 'route', id: Number(r) } : { kind: 'stop', stops: s!.split(',').map(Number) }, deeper)
    }
  }

  // Panel

  private show() {
    const p = this.current, panel = this.$('.panel')
    this.rowKeys = ''
    panel.hidden = !p; this.$('.home').hidden = !!p
    if (!p) return
    const deep = this.stack.length > 1
    let head = '', acts = ''
    if(p.kind==='street'){
      head=`<b class="badge" style="background:${p.pin.color}">${esc(p.pin.mark)}</b><div><h2>${esc(p.pin.title)}</h2></div>`
    }else if(p.kind==='network'){
      head='<div><h2>'+pick('מצב הקווים','Service')+'</h2></div>'
      acts=`<div class="acts tabs">${([['rail',t('trains')],['gaps',pick('מרווחים','Gaps')],['busy',pick('עומס','Busy Stops')],['weekend',pick('סופ״ש','Weekend')]] as const).map(([tab,name])=>`<button class="soft" data-tab="${tab}" aria-pressed="${tab===p.tab}">${name}</button>`).join('')}</div>`
    }else if (p.kind === 'stop') {
      const s = this.stops[p.stops[0]], red = this.stations.find(x => x.stops.includes(p.stops[0]))
      head = `<i class="dot big${red ? ' rail' : ''}"></i><div><h2>${esc(pick(s[1], s[2]))}</h2><p>${red?.heavy?agency(2):red ? t('redLine') : `${t('code')} ${s[0]}`}</p></div>`
    } else {
      const r = p.kind === 'route' ? this.feed.routes.get(p.id) : this.feed.vehicles.get(p.id)?.route
      if (!r) { this.lose(); return }
      head = `${badge(r)}<div><h2>${esc(pick(...r.dest))}</h2><p>${r.rail && r.agency!==2 ? t('redLine') : agency(r.agency)}<span class="heard"></span></p></div>`
      acts = p.kind === 'vehicle' ? `<div class="acts"><button class="soft follow"></button><button class="soft whole">${icon('whole')}${t('whole')}</button></div><div class="acts"><button class="soft cab">${pick('מושב הנהג','Driver View')}</button><button class="soft seat">${pick('מושב נוסע','Passenger')}</button></div>` : ''
    }
    this.$('.panel header').innerHTML = `${head}<button class="icon${deep ? ' back' : ''}" aria-label="${t('close')}">${icon(deep ? 'back' : 'close')}</button>${acts}`
    for(const b of this.root.querySelectorAll<HTMLButtonElement>('[data-tab]'))b.onclick=()=>{
      if(p.kind==='network'){p.tab=b.dataset.tab as Network;this.show()}
    }
    const follow = this.root.querySelector<HTMLElement>('.follow')
    if (follow && p.kind === 'vehicle') {
      this.$('.cab').onclick=()=>this.host.cabin(p.id,'driver')
      this.$('.seat').onclick=()=>this.host.cabin(p.id,'passenger')
      follow.onclick = () => { this.host.follow(!this.host.following()); this.refresh() }
      this.$('.whole').onclick = () => { const r = this.feed.vehicles.get(p.id)?.route; if (r) this.open({ kind: 'route', id: r.id }, true) }
    }
    this.$('.panel header .icon').onclick = () => (deep ? this.back() : this.open(undefined))
    this.$('.panel .list').scrollTop = 0
    this.$('.panel .list').className='list'
    delete this.$('.panel .list').dataset.detail
    this.refresh()
  }

  /** Says why an open vehicle left the map: it reached its last stops, or it just stopped reporting. */
  private lose() { this.open(undefined); this.toast(t(this.ending ? 'gone' : 'lost')) }
  private ending = false

  private when(at: number, least = 0) {
    const left = at - this.feed.now(), m = Math.max(least, left < 20 ? 0 : 1, Math.round(left / 60))
    if (m < 1) return `<b class="now">${t('now')}</b>`
    return m < 60 ? `<b>${minutes(m)}</b>` : `<b>${clock(at)}</b>`
  }

  /** Runs every second: rows are rebuilt only when their order changes, otherwise only the times change. */
  private refresh() {
    const late = this.feed.behind(), st = this.$('.status')
    st.className = `status ${late === undefined ? (this.feed.broken ? 'bad' : 'wait') : late > 120 ? 'old' : 'ok'}`
    const say = late === undefined ? (!this.feed.broken ? t('loading') : this.feed.lastGood ? t('stopped') + clock(this.feed.lastGood) : t('offline')) : `${t('live')} · ${delay(late)}`
    if (this.said !== say || !st.lastElementChild!.innerHTML) st.lastElementChild!.innerHTML = this.said = say
    this.$('time').textContent = clock(this.feed.shownAt())
    let rail = 0, bus = 0
    for (const v of this.feed.vehicles.values()) if (v.alpha > 0.2) { if (v.route.rail) rail++; else bus++ }
    const ready=late!==undefined&&(bus+rail>0||this.feed.vehicles.size===0)
    this.$('.n-rail').textContent=ready?count(rail):''
    this.$('.n-bus').textContent=ready?count(bus):''
    const weekend=this.$('.weekend-off')
    weekend.hidden=!this.host.layers.weekend
    weekend.textContent=pick('סופ״ש ','Weekend ')+this.host.layers.weekend+' ×'
    weekend.onclick=()=>{this.host.layers.weekend='';this.host.layers.rebuild();this.refresh()}
    const layers=this.host.layers,info=this.$('.street-status')
    const status=[...new Set([layers.bikes&&layers.status('mobility'),layers.roads&&layers.status('traffic')].filter(Boolean))].join(' · ')
    info.hidden=!status;if(info.textContent!==status)info.textContent=status
    if (this.welcome) {
      const s = this.card.querySelector<HTMLElement>('.status')!, go = this.card.querySelector<HTMLButtonElement>('.go')!, any = late !== undefined && rail + bus > 0
      s.className = st.className; s.lastElementChild!.textContent = any ? onMap(bus, rail) : say
      go.disabled = !any; go.textContent = t(any && !rail ? 'rideBus' : 'ride')
    }
    const p = this.current
    if (!p || this.$('.panel').hidden) return
    if(p.kind==='street'||p.kind==='network'){this.details(p);return}
    const fo = this.root.querySelector<HTMLElement>('.follow'), on = String(this.host.following())
    if (fo && fo.dataset.on !== on) { fo.dataset.on = on; fo.innerHTML = `${icon('follow')}${t(on === 'true' ? 'unfollow' : 'follow')}` }
    const rows: { key: string; html: string; time?: string }[] = []
    // A predicted position alone cannot confirm that a vehicle passed a stop.
    const far = (v: Vehicle, s: number) => (s - v.s > 120 ? 1 : 0)
    let title = ''
    if (p.kind === 'stop') {
      title=pick('יציאות משוערות','Estimated Departures')
      const all=p.stops.flatMap(i=>this.stats.board(i)).filter(d=>d.at>=this.feed.now()-10&&this.feed.vehicles.has(d.vehicle.id)&&!this.feed.stale(d.vehicle)).sort((a,b)=>a.at-b.at)
      for (const {vehicle:v,at,delay:lag} of all.slice(0,25)){
        const note=lag!==undefined&&lag>=60?' +'+minutes(Math.round(lag/60)):''
        rows.push({key:v.id+note,html:`<button class="item" data-v="${esc(v.id)}">${badge(v.route)}<span>${esc(pick(...v.route.dest))}<small>${agency(v.route.agency)}${note}</small></span><em class="time"></em></button>`,time:this.when(at)})
      }
      if (!rows.length) rows.push({ key: 'none', html: `<p class="empty">${t(this.feed.behind() === undefined ? (this.feed.broken ? 'offline' : 'loading') : 'quiet')}</p>` })
    } else if (p.kind === 'vehicle') {
      const v = this.feed.vehicles.get(p.id)
      if (!v) { this.lose(); return }
      if (p.route !== v.route.id) { p.route = v.route.id; this.show(); this.host.select(p); return }
      title = t('next')
      const last = v.fixes[v.fixes.length - 1], stale = this.feed.stale(v)
      const status = stale ? pick('אין עדכון','Stale') : Math.abs(v.s-v.lag-last)>5 ? pick('מיקום משוער','Estimated position') : pick('מיקום מדווח','Reported position')
      const heard = status+' · '+pick('דיווח ','Report ')+age(this.feed.now()-v.fixes[v.fixes.length-2]), h = this.$('.heard')
      if (h.textContent !== heard) h.textContent = heard
      h.classList.toggle('stale',stale)
      this.ending = v.route.stops.at(-1)!.s - last < 500
      let first = true
      for (const c of v.route.stops) if (c.s >= last - 5) {
        const at=this.feed.arrival(v,c.s)
        const time=stale||at<this.feed.now()-15 ? pick('לא ידוע','Unknown') : this.when(at,first?far(v,c.s):1)
        rows.push({ key: `${c.stop}`, html: this.stopRow(c.stop, v.route.rail), time })
        first = false
      }
    } else {
      const r = this.feed.routes.get(p.id)!, on = [...this.on(r)].sort((a, b) => b.s - a.s)
      title = t('stops')
      if (!on.length) rows.push({ key: 'none', html: `<p class="empty">${t('lineQuiet')}</p>` })
      let k = on.length - 1
      for (const c of r.stops) {
        while (k >= 0 && on[k].s < c.s - 20) { rows.push({ key: on[k].id, html: `<button class="item car" data-v="${esc(on[k].id)}">${badge(r)}<span>${away(Math.max(0, c.s - on[k].s))}</span><em class="time"></em></button>`, time: this.when(this.feed.arrival(on[k], c.s), far(on[k], c.s)) }); k-- }
        rows.push({ key: `${c.stop}`, html: this.stopRow(c.stop, r.rail) })
      }
    }
    const list = this.$('.panel .list'), keys = 'rows:'+rows.map(r => r.key).join()
    if (keys !== this.rowKeys) {
      this.rowKeys = keys
      const keep = list.scrollTop
      list.innerHTML = `<h3>${title}</h3>${rows.map(r => r.html).join('')}`; list.scrollTop = keep
      list.classList.toggle('track', p.kind !== 'stop'); list.classList.toggle('rail', p.kind !== 'stop' && !!(p.kind === 'route' ? this.feed.routes.get(p.id) : this.feed.vehicles.get(p.id)?.route)?.rail)
      this.wire(list, true)
    }
    const items = list.querySelectorAll(':scope > .item')
    rows.forEach((r, i) => { const e = items[i]?.querySelector('.time'); if (e && r.time && e.innerHTML !== r.time) e.innerHTML = r.time })
    this.extra(list,p)
    this.edge(list)
  }
  private detailKey=''
  private details(p:Extract<Pick,{kind:'street'|'network'}>){
    const list=this.$('.panel .list'),layers=this.host.layers
    let html=''
    const row=(attrs:string,title:string,info:string,icon='',end='')=>`<button class="item" ${attrs}>${icon}<span>${esc(title)}<small>${esc(info)}</small></span><em>${end}</em></button>`
    if(p.kind==='street'){
      html='<p class="source">'+esc(description(p.pin))+'</p>'
      if(p.pin.url&&(!p.pin.expires||p.pin.expires>Date.now()))html+='<a class="item" target="_blank" rel="noopener noreferrer" href="'+esc(p.pin.url)+'">'+pick('לפתיחה אצל המפעיל','Open Provider')+' ↗</a>'
    }else if(p.tab==='rail'){
      const trains=[...this.feed.vehicles.values()].filter(v=>v.route.rail&&v.alpha>.2&&!this.feed.stale(v))
      for(const id of [22,2]){
        const group=trains.filter(v=>v.route.agency===id).sort((a,b)=>a.route.short.localeCompare(b.route.short,undefined,{numeric:true}))
        html+='<h3>'+(id===2?agency(2):t('redLine'))+' · '+group.length+'</h3>'
        if(!group.length)html+='<p class="empty">'+t(this.feed.broken?'offline':'quiet')+'</p>'
        for(const v of group){
          const next=v.route.stops.find(c=>c.s>v.fixes.at(-1)!)
          html+=row('data-v="'+esc(v.id)+'"',pick(...v.route.dest),next?this.stopName(next.stop):'',badge(v.route))
        }
      }
    }else if(p.tab==='gaps'){
      html='<h3>'+pick('שני אוטובוסים בתוך שתי דקות · משוער','Two Buses Within 2 Minutes · Estimated')+'</h3>'
      const pairs=this.stats.bunches.filter(b=>!b.front.vehicle.route.rail&&b.front.at>=this.feed.now())
      if(!pairs.length)html+='<p class="empty">'+pick('לא נמצאו צמדים','No pairs reported')+'</p>'
      for(const {front,back,followingGap} of pairs.slice(0,40)){
        const next=followingGap===undefined?'':' · '+pick('הבא בעוד ','Then ')+minutes(Math.round(followingGap/60))
        html+=row('data-s="'+front.stop+'"',this.stopName(front.stop),clock(front.at)+' / '+clock(back.at)+next,badge(front.vehicle.route))
      }
    }else if(p.tab==='busy'){
      const hour=Number(clock(this.feed.now()).slice(0,2)),i=hour<4?6:hour<6?0:hour<9?1:hour<12?2:hour<15?3:hour<19?4:5
      html='<h3>'+pick('תיקופים בנובמבר 2026','Nov 2026 Validations')+' · <bdi>'+['04–06','06–09','09–12','12–15','15–19','19–24','00–04'][i]+'</bdi></h3>'
      const distinct=new Set<string>()
      const top=this.stops.map(([code],stop)=>({stop,code,n:this.use[code]?.[i]??0})).filter(q=>q.n&&!distinct.has(q.code)&&distinct.add(q.code)).sort((a,b)=>b.n-a.n)
      for(const {stop,n} of top.slice(0,25))html+=row('data-s="'+stop+'"',this.stopName(stop),t('code')+' '+this.stops[stop][0],'',count(n))
      if(!top.length)html+='<p class="empty">'+t(this.dataLoaded?'loading':'offline')+'</p>'
    }else{
      html='<h3>'+pick('נעים בסופ״ש · מסלולים בלבד','Weekend Shuttle Routes · No Live Tracking')+'</h3>'
      for(const line of layers.weekendRoutes)html+=row('data-week="'+esc(line)+'"',line,'','',line===layers.weekend?'✓':'')
      if(!layers.weekendRoutes.length)html+='<p class="empty">'+t(layers.infrastructureFailed?'offline':'loading')+'</p>'
    }
    if(this.detailKey===html&&list.dataset.detail==='1')return
    list.dataset.detail='1';this.detailKey=html
    const y=list.scrollTop;list.innerHTML=html;list.scrollTop=y
    this.wire(list,true)
    for(const b of list.querySelectorAll<HTMLButtonElement>('[data-week]'))b.onclick=()=>{
      layers.weekend=layers.weekend===b.dataset.week?'':b.dataset.week!
      layers.rebuild();this.open(undefined)
    }
    this.edge(list)
  }
  private stopName(i:number){const s=this.stops[i];return pick(s[1],s[2])}
  private extra(list:HTMLElement,p:Extract<Pick,{kind:'stop'|'vehicle'|'route'}>){
    if(p.kind==='route')return
    let section=list.querySelector<HTMLElement>('.context')
    if(!section){section=document.createElement('section');section.className='context';list.append(section)}
    let html=''
    if(p.kind==='stop'){
      const stop=p.stops[0],s=this.stops[stop],total=this.use[s[0]]?.reduce((a,b)=>a+b,0)
      const near=this.host.layers.nearby(s[3],s[4]),kinds=new Set<string>()
      const options=near.filter(({p})=>{
        const key=p.rental?.provider??(p.mark==='P'?'parking':'bike')
        if(kinds.has(key))return false
        kinds.add(key);return true
      })
      this.nearby=options.map(q=>q.p)
      if(options.length)html+='<h3>'+pick('ליד התחנה','Near This Stop')+'</h3>'
      options.forEach(({p,d},i)=>{
        html+=`<button class="item" data-pin="${i}"><b class="badge" style="background:${p.color}">${esc(p.mark)}</b><span>${esc(p.title)}<small>${esc(p.detail.split(' · ').slice(0,p.mark==='P'?1:3).join(' · '))}</small></span><em>${distance(d)}</em></button>`
      })
      for(const friday of [false,true]){
        const last=p.stops.flatMap(i=>this.stats.last(i,friday)).sort((a,b)=>b.seconds-a.seconds)
        if(!last.length)continue
        html+='<h3>'+ (friday?pick('לפני שבת','Before Shabbat'):pick('נסיעות אחרונות','Last Departures'))+' · '+last[0].date.slice(5).split('-').reverse().join('/')+' · '+pick('מתוכנן','Scheduled')+'</h3>'
        const seen=new Set<string>()
        for(const q of last){
          const r=this.feed.routes.get(q.route)
          if(!r||seen.has(r.agency+'/'+r.short+'/'+r.dest[0]))continue
          seen.add(r.agency+'/'+r.short+'/'+r.dest[0])
          const hm=[Math.floor(q.seconds/3600)%24,Math.floor(q.seconds/60)%60].map(v=>String(v).padStart(2,'0')).join(':')
          html+=`<button class="item" data-r="${r.id}">${badge(r)}<span>${esc(pick(...r.dest))}</span><em dir="ltr">${hm}${q.seconds>=86400?' +1':''}</em></button>`
        }
      }
      if(total)html+='<p class="source">'+pick('תיקופים בנובמבר 2026','November 2026 Validations')+' · '+count(total)+'</p>'
    }else{
      const v=this.feed.vehicles.get(p.id)
      if(!v)return
      const transfers=this.stats.connections(v).slice(0,6)
      if(transfers.length)html='<h3>'+pick('החלפות אפשריות · משוער','Possible Transfers · Estimated')+'</h3>'
      for(const {from,to,walk,wait} of transfers){
        const r=to.vehicle.route
        html+=`<button class="item" data-v="${esc(to.vehicle.id)}">${badge(r)}<span>${esc(pick(...r.dest))}<small>${esc(this.stopName(from.stop))} · ${clock(from.at)} → ${clock(to.at)}</small><small>${pick('הליכה ומעבר','Transfer')} ${minutes(Math.ceil(walk/60))} · ${pick('זמן נוסף','Spare')} ${minutes(Math.floor((wait-walk)/60))}</small></span></button>`
      }
    }
    if(section.dataset.html!==html){
      section.dataset.html=html;section.innerHTML=html
      this.wire(section,true)
    }
  }
  private stopRow(i: number, rail: boolean) {
    const s = this.stops[i], ids = rail ? this.stations.find(x => x.stops.includes(i))?.stops ?? [i] : [i]
    return `<button class="item" data-s="${ids}"><i class="dot${rail ? ' rail' : ''}"></i><span>${esc(pick(s[1], s[2]))}</span><em class="time"></em></button>`
  }
  private *on(r: Route) { for (const v of this.feed.vehicles.values()) if (v.route === r && v.alpha > 0.2 && !this.feed.stale(v)) yield v }
}
