export type Lang = 'he' | 'en'
const T = {
  search: ['קו או תחנה', 'Line or stop'], clear: ['ניקוי', 'Clear'], close: ['סגירה', 'Close'],
  near: ['לידי', 'Near Me'], at: ['בתחנת ', 'At '], moving: ['בנסיעה', 'Moving'], follow: ['מעקב', 'Follow'], unfollow: ['הפסקת מעקב', 'Unfollow'], whole: ['כל הקו', 'Whole Line'], next: ['התחנות הבאות', 'Next Stops'], live: ['חי', 'Live'], hint: ['לחצו על רכבת כדי לנסוע איתה', 'Tap a train to ride along'], trains: ['רכבות', 'Trains'], menu: ['חזרה', 'Back'], redLine: ['הקו האדום', 'Red Line'], buses: ['אוטובוסים', 'Buses'], other: ['English', 'עברית'],
  lines: ['קווים', 'Lines'], stops: ['תחנות', 'Stops'], none: ['לא נמצאו קווים או תחנות', 'No lines or stops found'],
  estimated: ['זמן משוער', 'Estimated'], now: ['עכשיו', 'Now'], quiet: ['אין כרגע כלי רכב בדרך', 'Nothing on the way right now'],
  code: ['תחנה', 'Stop'], passed: ['עבר', 'Passed'], lineQuiet: ['אין כרגע כלי רכב בקו', 'No vehicles running right now'],
  offline: ['אין חיבור לנתונים החיים', 'Live data unavailable'], loading: ['טוען', 'Loading'], outside: ['המיקום שלך מחוץ למפה', 'You are outside this map'],
  noLocation: ['אין גישה למיקום', 'Location is turned off'], about: ['אודות', 'About'], gone: ['הנסיעה הסתיימה', 'This trip has ended'], lost: ['אין מיקום עדכני', 'No recent position'], stopped: ['הנתונים נעצרו ב־', 'Live data stopped at '], positions: ['מיקומים מ', 'Positions from '],
  north: ['צפון למעלה', 'Face North'],
  tag: ['אוטובוסים ורכבות אמיתיים, בזמן אמת', 'Real buses and trains, live'], ride: ['נסיעה ברכבת', 'Ride a Train'], rideBus: ['נסיעה באוטובוס', 'Ride a Bus'],
  source: ['המיקומים מגיעים ממשרד התחבורה, בעיכוב של כשתי דקות. התנועה בין הדיווחים וזמני ההגעה משוערים. השחזור מבוסס על דגימות כל חמש דקות. מזג האוויר נמדד בנתב״ג.', 'Positions come from the Ministry of Transport, about 2 minutes behind. Movement between reports, station platforms, interiors and arrival times are estimates. Replay uses five-minute samples. Weather is observed at Ben Gurion Airport.'],
} as const
export type Key = keyof typeof T
/** Chosen in index.html, before the first frame. */
export let lang: Lang = document.documentElement.lang === 'he' ? 'he' : 'en'
export function setLang(l: Lang) { lang = l; try { localStorage.setItem('lang', l) } catch { /* Private storage */ } document.documentElement.lang = l; document.documentElement.dir = l === 'he' ? 'rtl' : 'ltr' }
export const t = (k: Key) => T[k][lang === 'he' ? 0 : 1]
/** Picks the reader's language, or Hebrew when no English name was published. */
export const pick = (he: string, en: string) => (lang === 'en' && en) || he
export const minutes = (m: number) => (lang === 'he' ? `${m} דק׳` : `${m} min`)
export const age = (sec: number) => {
  if (sec < 120) return lang === 'he' ? `לפני ${Math.max(0, Math.floor(sec))} שנ׳` : `${Math.max(0, Math.floor(sec))}s ago`
  const m = Math.max(1, Math.round(sec / 60))
  return lang === 'he' ? (m === 1 ? 'לפני דקה' : m === 2 ? 'לפני 2 דקות' : `לפני ${m} דקות`) : `${m} min ago`
}
/** Timestamp of the batch, separate from the selected vehicle's report. */
export const delay = (sec: number) => sec > 120 ? pick('עדכון ישן','Delayed') : pick('מיקום משוער','Estimated')
/** What is on the map now: "Live: 990 buses, 15 trains". */
export const onMap = (bus: number, rail: number) => {
  const n = (k: number, one: string, many: string) => (k ? [k === 1 ? one : `${count(k)} ${many}`] : [])
  return lang === 'he' ? `בזמן אמת: ${[...n(bus, 'אוטובוס אחד', 'אוטובוסים'), ...n(rail, 'רכבת אחת', 'רכבות')].join(', ')}` : `Live: ${[...n(bus, '1 bus', 'buses'), ...n(rail, '1 train', 'trains')].join(', ')}`
}
/** Rounded the way a person would say it. */
export const distance = (m: number) => {
  const he = lang === 'he'
  return m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} ${he ? 'מ׳' : 'm'}` : `${(m / 1000).toFixed(1)} ${he ? 'ק״מ' : 'km'}`
}
export const away = (m: number) => (lang === 'he' ? `בעוד ${distance(m)}` : `${distance(m)} away`)
/** Which way a stop faces, told by the stop after it. */
export const toward = (name: string) => (lang === 'he' ? `לכיוון ${name}` : `Toward ${name}`)
export const count = (n: number) => n.toLocaleString('en-US')
const AGENCY: Record<number, [string, string]> = {
  2: ['רכבת ישראל','Israel Railways'], 3: ['אגד', 'Egged'], 5: ['דן', 'Dan'], 7: ['נסיעות ותיירות', 'NTT'], 14: ['נתיב אקספרס', 'Nateev Express'], 15: ['מטרופולין', 'Metropoline'], 16: ['סופרבוס', 'Superbus'],
  18: ['קווים', 'Kavim'], 22: ['תבל', 'Tevel'], 23: ['גלים', 'Galim'], 25: ['אלקטרה אפיקים', 'Electra Afikim'], 31: ['דן בדרום', 'Dan BaDarom'], 34: ['תנופה', 'Tnufa'],
  35: ['בית שמש אקספרס', 'Beit Shemesh Express'], 39: ['דן נתיבים', 'Dan Netivim'], 40: ['יונייטד טורס', 'United Tours'], 135: ['דרך אגד', 'Derech Egged'],
}
export const agency = (id: number) => pick(...(AGENCY[id] ?? ['', '']))
