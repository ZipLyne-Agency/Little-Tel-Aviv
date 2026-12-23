import { age, agency, away, count, delay, lang, minutes, onMap, pick, setLang, t, toward } from './i18n.ts'
import type { LiveFeed, Vehicle } from './live.ts'
import type { RawStop, Route } from './shared/routes.ts'
import type { Station } from './overlay.ts'

export type Pick = { kind: 'vehicle'; id: string; /** Filled in when opened, to notice a vehicle starting another route. */ route?: number } | { kind: 'route'; id: number } | { kind: 'stop'; stops: number[] }
export interface Host { select(p: Pick | undefined): void; near(): void; follow(on: boolean): void; following(): boolean; north(): void; language(): void; buses(on: boolean): void; /** The best vehicle for a first ride. */ ride(): Pick | undefined }

const ICON = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', back: '<path d="m9 5 7 7-7 7"/>',
  bus: '<rect x="5" y="4" width="14" height="13" rx="3"/><path d="M5 11h14M8 17v2.5M16 17v2.5"/>', follow: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>', whole: '<path d="M3 12h18"/><circle cx="8" cy="12" r="2.4"/><circle cx="16" cy="12" r="2.4"/>',
  near: '<path d="M20 4 4 10.6l6.8 2.6L13.4 20z"/>', north: '<path d="M12 3 7 20l5-3.6L17 20z"/>',
}
const icon = (k: keyof typeof ICON) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
const norm = (s: string) => s.toLowerCase().replace(/["'׳״`’\-/,.]/g, ' ').replace(/\s+/g, ' ').trim()
const clock = (s: number) => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' })
const badge = (r: Route) => `<b class="badge${r.rail ? ' rail' : ''}">${esc(r.short)}</b>`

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
  private begin() {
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
    document.querySelector<HTMLAnchorElement>('#built')!.href = `https://ziplyne.agency${lang === 'he' ? '/he' : ''}`
    this.greet()
    const query = this.root.querySelector('input')?.value ?? ''
    document.title = pick('תל אביב הקטנה', 'Little Tel Aviv')
    this.root.innerHTML = `
<section class="side">
  <div class="card home"><div class="brand"><b>${pick('<i>תל אביב</i> הקטנה', 'Little <i>Tel Aviv</i>')}</b><button class="soft lang" lang="${lang === 'he' ? 'en' : 'he'}">${t('other')}</button></div><p class="tag">${t('tag')}</p>
    <label class="find">${icon('search')}<input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="${t('search')}" aria-label="${t('search')}"><button class="clear" hidden aria-label="${t('clear')}">${icon('close')}</button></label>
    <div class="results" hidden><div class="list"></div></div>
    <div class="more-home"><button class="line redline"><b class="badge rail">1</b><span>${t('redLine')}</span><em class="n-rail"></em></button>
    <button class="line chip" aria-pressed="${this.busesOn}"><b class="badge">${icon('bus')}</b><span>${t('buses')}</span><em class="n-bus"></em><i class="switch"></i></button>
    <p class="foot"><span>${t('hint')}</span><button class="about">${t('about')}</button></p></div>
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
    this.$('.chip').onclick = e => { this.busesOn = !this.busesOn; (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(this.busesOn)); this.host.buses(this.busesOn) }
    this.$('.near').onclick = () => this.host.near()
    this.$('.redline').onclick = () => {
      const live = new Map<number, number>(); for (const v of this.feed.vehicles.values()) if (v.route.rail) live.set(v.route.id, (live.get(v.route.id) ?? 0) + 1)
      const r = [...this.feed.routes.values()].filter(r => r.rail).sort((a, b) => (live.get(b.id) ?? 0) - (live.get(a.id) ?? 0) || b.line.length - a.line.length)[0]
      this.open({ kind: 'route', id: r.id })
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
      const short = norm(r.short), dest = norm(r.dest.join(' ')), red = r.rail && norm('הקו האדום red line').includes(n)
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
      + (st.length || found.length ? `<h3>${t('stops')}</h3>${st.map(s => row(`data-s="${s.stops}"`, `<i class="dot rail"></i><span>${esc(pick(s.he, s.en))}</span><em>${t('redLine')}</em>`)).join('')}${found.map(i => row(`data-s="${i}"`, `<i class="dot"></i><span>${esc(pick(this.stops[i][1], this.stops[i][2]))}${this.facing(i, found)}</span><em>${this.stops[i][0]}</em>`)).join('')}` : '')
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
      const { r, s, v } = b.dataset
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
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
    if (p.kind === 'stop') {
      const s = this.stops[p.stops[0]], red = this.stations.some(x => x.stops.includes(p.stops[0]))
      head = `<i class="dot big${red ? ' rail' : ''}"></i><div><h2>${esc(pick(s[1], s[2]))}</h2><p>${red ? t('redLine') : `${t('code')} ${s[0]}`}</p></div>`
    } else {
      const r = p.kind === 'route' ? this.feed.routes.get(p.id) : this.feed.vehicles.get(p.id)?.route
      if (!r) { this.lose(); return }
      head = `${badge(r)}<div><h2>${esc(pick(...r.dest))}</h2><p>${r.rail ? t('redLine') : agency(r.agency)}<span class="heard"></span></p></div>`
      acts = p.kind === 'vehicle' ? `<div class="acts"><button class="soft follow"></button><button class="soft whole">${icon('whole')}${t('whole')}</button></div>` : ''
    }
    this.$('.panel header').innerHTML = `${head}<button class="icon${deep ? ' back' : ''}" aria-label="${t('close')}">${icon(deep ? 'back' : 'close')}</button>${acts}`
    const follow = this.root.querySelector<HTMLElement>('.follow')
    if (follow && p.kind === 'vehicle') {
      follow.onclick = () => { this.host.follow(!this.host.following()); this.refresh() }
      this.$('.whole').onclick = () => { const r = this.feed.vehicles.get(p.id)?.route; if (r) this.open({ kind: 'route', id: r.id }, true) }
    }
    this.$('.panel header .icon').onclick = () => (deep ? this.back() : this.open(undefined))
    this.$('.panel .list').scrollTop = 0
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
    st.className = `status ${late === undefined ? (this.feed.broken ? 'bad' : 'wait') : late > 240 ? 'old' : 'ok'}`
    const say = late === undefined ? (!this.feed.broken ? t('loading') : this.feed.lastGood ? t('stopped') + clock(this.feed.lastGood) : t('offline')) : `${t('live')} · ${delay(late)}`
    if (this.said !== say || !st.lastElementChild!.innerHTML) st.lastElementChild!.innerHTML = this.said = say
    this.$('time').textContent = clock(this.feed.now())
    let rail = 0, bus = 0
    for (const v of this.feed.vehicles.values()) if (v.alpha > 0.2) { if (v.route.rail) rail++; else bus++ }
    this.$('.n-rail').textContent = rail ? `${count(rail)} ${t('trains')}` : ''; this.$('.n-bus').textContent = bus ? count(bus) : ''
    if (this.welcome) {
      const s = this.card.querySelector<HTMLElement>('.status')!, go = this.card.querySelector<HTMLButtonElement>('.go')!, any = late !== undefined && rail + bus > 0
      s.className = st.className; s.lastElementChild!.textContent = any ? onMap(bus, rail) : say
      go.disabled = !any; go.textContent = t(any && !rail ? 'rideBus' : 'ride')
    }
    const p = this.current
    if (!p || this.$('.panel').hidden) return
    const fo = this.root.querySelector<HTMLElement>('.follow'), on = String(this.host.following())
    if (fo && fo.dataset.on !== on) { fo.dataset.on = on; fo.innerHTML = `${icon('follow')}${t(on === 'true' ? 'unfollow' : 'follow')}` }
    const rows: { key: string; html: string; time?: string }[] = []
    // "Now" waits until the vehicle is at the stop on the map too, which shows a moment ago.
    const far = (v: Vehicle, s: number) => (s - v.s > 120 ? 1 : 0)
    let title = ''
    if (p.kind === 'stop') {
      title = t('estimated')
      const all: { v: Vehicle; at: number; near: number }[] = []
      for (const i of p.stops) for (const c of this.calls.get(i) ?? []) for (const v of this.on(c.route)) {
        const last = v.fixes[v.fixes.length - 1], at = this.feed.arrival(v, c.s)
        if (c.s > last + 15 && at - this.feed.now() < 5400 && at - this.feed.now() > -90) all.push({ v, at, near: far(v, c.s) })
      }
      for (const { v, at, near } of all.sort((a, b) => a.at - b.at).slice(0, 25)) rows.push({ key: v.id, html: `<button class="item" data-v="${v.id}">${badge(v.route)}<span>${esc(pick(...v.route.dest))}</span><em class="time"></em></button>`, time: this.when(at, near) })
      if (!rows.length) rows.push({ key: 'none', html: `<p class="empty">${t(this.feed.behind() === undefined ? (this.feed.broken ? 'offline' : 'loading') : 'quiet')}</p>` })
    } else if (p.kind === 'vehicle') {
      const v = this.feed.vehicles.get(p.id)
      if (!v) { this.lose(); return }
      if (p.route !== v.route.id) { p.route = v.route.id; this.show(); this.host.select(p); return }
      title = t('next')
      const last = v.fixes[v.fixes.length - 1], heard = ` · ${age(this.feed.now() - v.fixes[v.fixes.length - 2])}`, h = this.$('.heard')
      if (h.textContent !== heard) h.textContent = heard
      this.ending = v.route.stops.at(-1)!.s - last < 500
      // The map shows a moment ago, so a stop still ahead on screen may already be behind the vehicle.
      let first = true
      for (const c of v.route.stops) if (c.s > v.s + 5) {
        const done = c.s <= last + 15
        rows.push({ key: `${c.stop}`, html: this.stopRow(c.stop, v.route.rail), time: done ? t('passed') : this.when(this.feed.arrival(v, c.s), first ? far(v, c.s) : 1) })
        if (!done) first = false
      }
    } else {
      const r = this.feed.routes.get(p.id)!, on = [...this.on(r)].sort((a, b) => b.s - a.s)
      title = t('stops')
      if (!on.length) rows.push({ key: 'none', html: `<p class="empty">${t('lineQuiet')}</p>` })
      let k = on.length - 1
      for (const c of r.stops) {
        while (k >= 0 && on[k].s < c.s - 20) { rows.push({ key: on[k].id, html: `<button class="item car" data-v="${on[k].id}">${badge(r)}<span>${away(Math.max(0, c.s - on[k].s))}</span><em class="time"></em></button>`, time: this.when(this.feed.arrival(on[k], c.s), far(on[k], c.s)) }); k-- }
        rows.push({ key: `${c.stop}`, html: this.stopRow(c.stop, r.rail) })
      }
    }
    const list = this.$('.panel .list'), keys = rows.map(r => r.key).join()
    if (keys !== this.rowKeys) {
      this.rowKeys = keys
      const keep = list.scrollTop
      list.innerHTML = `<h3>${title}</h3>${rows.map(r => r.html).join('')}`; list.scrollTop = keep
      list.classList.toggle('track', p.kind !== 'stop'); list.classList.toggle('rail', p.kind !== 'stop' && !!(p.kind === 'route' ? this.feed.routes.get(p.id) : this.feed.vehicles.get(p.id)?.route)?.rail)
      this.wire(list, true)
    }
    const items = list.querySelectorAll('.item')
    rows.forEach((r, i) => { const e = items[i]?.querySelector('.time'); if (e && r.time && e.innerHTML !== r.time) e.innerHTML = r.time })
    this.edge(list)
  }
  private stopRow(i: number, rail: boolean) {
    const s = this.stops[i], ids = rail ? this.stations.find(x => x.stops.includes(i))?.stops ?? [i] : [i]
    return `<button class="item" data-s="${ids}"><i class="dot${rail ? ' rail' : ''}"></i><span>${esc(pick(s[1], s[2]))}</span><em class="time"></em></button>`
  }
  private *on(r: Route) { for (const v of this.feed.vehicles.values()) if (v.route === r && v.alpha > 0.2) yield v }
}
