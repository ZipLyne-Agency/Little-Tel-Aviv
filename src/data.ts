import type { Data } from './data.worker.ts'

const worker = new Worker(new URL('./data.worker.ts', import.meta.url), { type: 'module' })
const waiting = new Map<string, { resolve: (d: never) => void; reject: (e: Error) => void }>()
worker.onmessage = (e: MessageEvent<{ job: string; data: never; error?: string }>) => { const w = waiting.get(e.data.job)!; waiting.delete(e.data.job); if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.data) }
worker.onerror = e => { for (const w of waiting.values()) w.reject(new Error(e.message || 'worker')); waiting.clear() }
/** Downloads and prepares one part of the map, away from the page. */
export const load = <K extends keyof Data>(job: K) => new Promise<Data[K]>((resolve, reject) => { waiting.set(job, { resolve: resolve as (d: never) => void, reject }); worker.postMessage(job) })
