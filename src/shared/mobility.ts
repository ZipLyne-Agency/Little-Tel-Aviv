/** All timestamps are Unix milliseconds. Lines use GeoJSON [longitude, latitude]. */
export type StreetSource = 'bikes' | 'garages' | 'lime' | 'bird' | 'dott' | 'works' | 'jams' | 'incidents'
export type StreetStatus = {
  source: StreetSource
  state: 'fresh' | 'stale' | 'failed' | 'off'
  fetchedAt: number | null
  retryAt: number | null
  partial: boolean
}
type Point = { lon: number; lat: number; at: number }
export type BikeStation = Point & { name: string; bikes: number; ebikes: number }
export type Garage = Point & { name: string; status: 'available' | 'full' | 'limited' | 'closed' | 'unknown'; rate: string }
/** GBFS battery fraction. Only a validated provider rental link can supply a Dott target. */
export type Rental = Point & { provider: 'lime' | 'bird' | 'dott'; kind: 'scooter' | 'ebike'; rangeM: number | null; battery: number | null; dottTarget?:string }
export type Roadwork = { line: [number, number][]; street: string; work: string; lanes: string; start: string; end: string; from: string; to: string }
export type Jam = { line: [number, number][]; street: string; at: number; speedKmh: number; lengthM: number; delayS: number; level: number }
export type Incident = Point & { street: string; type: string; subtype: string }
export type Mobility = { sources: StreetStatus[]; bikes: BikeStation[]; garages: Garage[]; rentals: Rental[] }
export type Traffic = { sources: StreetStatus[]; works: Roadwork[]; jams: Jam[]; incidents: Incident[] }
