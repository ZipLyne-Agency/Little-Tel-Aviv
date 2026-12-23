export type Lang = 'he' | 'en'
const T = {
  search: ['קו או תחנה', 'Line or stop'], clear: ['ניקוי', 'Clear'], close: ['סגירה', 'Close'],
  near: ['לידי', 'Near Me'], at: ['בתחנת ', 'At '], moving: ['בנסיעה', 'Moving'], follow: ['מעקב', 'Follow'], unfollow: ['הפסקת מעקב', 'Stop Following'], whole: ['כל הקו', 'Whole Line'], next: ['התחנות הבאות', 'Next Stops'], live: ['חי', 'Live'], hint: ['לחצו על רכבת כדי לנסוע איתה', 'Tap a train to ride along'], trains: ['רכבות', 'Trains'], menu: ['חזרה', 'Back'], redLine: ['הקו האדום', 'Red Line'], buses: ['אוטובוסים', 'Buses'], other: ['English', 'עברית'],
  lines: ['קווים', 'Lines'], stops: ['תחנות', 'Stops'], none: ['לא נמצאו קווים או תחנות', 'No lines or stops found'],
  estimated: ['זמן משוער', 'Estimated'], now: ['עכשיו', 'Now'], quiet: ['אין כרגע כלי רכב בדרך', 'Nothing on the way right now'],
  code: ['תחנה', 'Stop'], passed: ['עבר', 'Passed'], lineQuiet: ['אין כרגע כלי רכב בקו', 'No vehicles running right now'],
  offline: ['אין חיבור לנתונים החיים', 'Live data unavailable'], loading: ['טוען', 'Loading'], outside: ['המיקום שלך מחוץ למפה', 'You are outside this map'],
  noLocation: ['אין גישה למיקום', 'Location is turned off'], about: ['אודות', 'About'], gone: ['הנסיעה הסתיימה', 'This trip has ended'], lost: ['אין מיקום עדכני', 'No recent position'], stopped: ['הנתונים נעצרו ב־', 'Live data stopped at '], positions: ['מיקומים מ', 'Positions from '],
  north: ['צפון למעלה', 'Face North'],
} as const
export type Key = keyof typeof T
export let lang: Lang = (() => {
  const q = new URLSearchParams(location.search).get('lang') ?? localStorage.getItem('lang')
  return q === 'he' || q === 'en' ? q : navigator.languages.some(l => /^(he|iw)/.test(l)) ? 'he' : 'en'
})()
export function setLang(l: Lang) { lang = l; localStorage.setItem('lang', l); document.documentElement.lang = l; document.documentElement.dir = l === 'he' ? 'rtl' : 'ltr' }
export const t = (k: Key) => T[k][lang === 'he' ? 0 : 1]
/** Picks the reader's language, or Hebrew when no English name was published. */
export const pick = (he: string, en: string) => (lang === 'en' && en) || he
export const minutes = (m: number) => (lang === 'he' ? `${m} דק׳` : `${m} min`)
export const age = (sec: number) => {
  const m = Math.max(1, Math.round(sec / 60))
  return lang === 'he' ? (m === 1 ? 'לפני דקה' : m === 2 ? 'לפני 2 דקות' : `לפני ${m} דקות`) : `${m} min ago`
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
  3: ['אגד', 'Egged'], 5: ['דן', 'Dan'], 7: ['נסיעות ותיירות', 'NTT'], 14: ['נתיב אקספרס', 'Nateev Express'], 15: ['מטרופולין', 'Metropoline'], 16: ['סופרבוס', 'Superbus'],
  18: ['קווים', 'Kavim'], 22: ['תבל', 'Tevel'], 23: ['גלים', 'Galim'], 25: ['אלקטרה אפיקים', 'Electra Afikim'], 31: ['דן בדרום', 'Dan BaDarom'], 34: ['תנופה', 'Tnufa'],
  35: ['בית שמש אקספרס', 'Beit Shemesh Express'], 39: ['דן נתיבים', 'Dan Netivim'], 40: ['יונייטד טורס', 'United Tours'], 135: ['דרך אגד', 'Derech Egged'],
}
export const agency = (id: number) => pick(...(AGENCY[id] ?? ['', '']))
