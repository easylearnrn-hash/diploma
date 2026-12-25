// Website visit counter (js/site-visits.js) and its report for admins (admin-analytics.html). Tables: supabase/site-analytics.sql
//   POST /site-analytics                      one page view or contact click; public, no answer body
//   GET  /site-analytics?from=…&to=…          the report; needs an admin session (x-admin-token)
import { verifyAdminToken } from '../_shared/admin-token.ts'
import { countryOf } from './zones.ts'

export interface Deps { env: (name: string) => string | undefined; fetchFn: typeof fetch; now?: () => number }

const SITE = new Set(['https://www.acnhs.am', 'https://acnhs.am'])
const REPORT_ORIGINS = ['https://www.acnhs.am', 'https://acnhs.am', 'http://localhost:8000', 'http://127.0.0.1:8000', 'null']
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp\/|curl|python|monitor|pingdom|gtmetrix/i
const DAY = /^\d{4}-\d{2}-\d{2}$/
const CONTACTS = new Set(['call', 'whatsapp', 'email', 'form'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SOURCES: [RegExp, string][] = [
  [/(^|\.)google\./, 'google'], [/(^|\.)bing\.com$/, 'bing'], [/(^|\.)yandex\./, 'yandex'], [/duckduckgo\.com$/, 'duckduckgo'], [/(^|\.)yahoo\./, 'yahoo'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook'], [/(^|\.)instagram\.com$/, 'instagram'], [/(^|\.)(t\.me|telegram\.org|telegram\.me)$/, 'telegram'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'], [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'], [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(chatgpt\.com|chat\.openai\.com)$/, 'chatgpt'], [/(^|\.)mail\.|(^|\.)outlook\./, 'email'],
]

export function pageOf(raw: unknown): string | null {
  let p = String(raw ?? '').split(/[?#]/)[0]
  try { p = decodeURIComponent(p) } catch (_e) { return null }
  if (!/^\/[\p{L}\p{N} _.,&'()/-]{0,140}$/u.test(p)) return null
  p = p.replace(/\.html$/i, '').replace(/\/index$/i, '/')
  return p === '/verify-transcript' ? '/verify' : p
}

// Host of the page that led here → a known name, or the host itself; null for the site's own pages
export function sourceOf(raw: unknown): string | null {
  const text = String(raw ?? '')
  if (text === 'direct') return 'direct'
  if (text === '' || text.length > 200) return null
  const host = text.toLowerCase()
  if (!/^[a-z0-9.-]{3,120}$/.test(host) || /(^|\.)acnhs\.am$/.test(host)) return null
  for (const [re, name] of SOURCES) if (re.test(host)) return name
  return host.replace(/^(www|m|l|lm)\./, '')
}

export function deviceOf(ua: string): string {
  if (/ipad|tablet|kindle|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'tablet'
  return /mobi|iphone|ipod|android/i.test(ua) ? 'phone' : 'computer'
}

async function rpc(deps: Deps, name: string, args: Record<string, unknown>): Promise<Response> {
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')!
  return await deps.fetchFn(`${deps.env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  })
}

let salt = { day: '', value: '' }
const yerevanDay = (ms: number): string => new Date(ms + 4 * 3600_000).toISOString().slice(0, 10)

async function visitorCode(deps: Deps, ip: string, ua: string, now: number): Promise<string | null> {
  const day = yerevanDay(now)
  if (salt.day !== day) {
    const res = await rpc(deps, 'site_visit_salt', {})
    if (!res.ok) return null
    salt = { day, value: String(await res.json()) }
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt.value}|${ip}|${ua}`)))
  return Array.from(hash.subarray(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function record(req: Request, deps: Deps, now: number): Promise<Response> {
  const origin = req.headers.get('Origin')
  const headers = { 'Access-Control-Allow-Origin': origin && SITE.has(origin) ? origin : 'null', Vary: 'Origin' }
  const done = (status = 204) => new Response(null, { status, headers })
  if (!origin || !SITE.has(origin)) return done(403)
  const ua = req.headers.get('User-Agent') || ''
  if (!ua || BOT.test(ua)) return done()
  const text = await req.text()
  if (text.length > 1000) return done(413)
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch (_e) { return done(400) }
  const page = pageOf(body?.page)
  const contact = body?.contact == null ? null : String(body.contact)
  if (!page || (contact !== null && !CONTACTS.has(contact))) return done(400)
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
  const visitor = await visitorCode(deps, ip, ua, now)
  if (!visitor) return done(503)
  const res = await rpc(deps, 'site_visit_add', {
    p_visitor: visitor, p_kind: contact ? 'contact' : 'view', p_page: page, p_detail: contact, p_source: contact ? null : sourceOf(body.from),
    p_country: countryOf(body.zone), p_device: deviceOf(ua),
  })
  return done(res.ok ? 204 : 503)
}

async function report(req: Request, deps: Deps, now: number): Promise<Response> {
  const origin = req.headers.get('Origin')
  const allowed = (deps.env('ADMIN_AUTH_ORIGINS')?.split(',').map((s) => s.trim()).filter(Boolean)) || REPORT_ORIGINS
  const headers = {
    'Access-Control-Allow-Origin': origin && allowed.includes(origin) ? origin : 'null', 'Access-Control-Allow-Headers': 'authorization, apikey, x-admin-token',
    'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin', 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
  }
  const answer = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers })
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (origin && !allowed.includes(origin)) return answer(403, { code: 'forbidden_origin' })

  const claims = await verifyAdminToken(deps.env('ADMIN_TOKEN_SECRET') || '', req.headers.get('x-admin-token'), now)
  if (!claims || !UUID.test(claims.sub)) return answer(401, { code: 'unauthorized' })
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')!
  const who = await deps.fetchFn(`${deps.env('SUPABASE_URL')}/rest/v1/admin_users?select=id&id=eq.${claims.sub}&status=eq.active`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  if (!who.ok) return answer(503, { code: 'auth_unavailable' })
  if (((await who.json()) as unknown[]).length !== 1) return answer(401, { code: 'unauthorized' })

  const q = new URL(req.url).searchParams
  const from = q.get('from') || '', to = q.get('to') || ''
  const span = (Date.parse(to) - Date.parse(from)) / 86400_000
  if (!DAY.test(from) || !DAY.test(to) || !(span >= 0 && span <= 800)) return answer(400, { code: 'bad_period' })
  const res = await rpc(deps, 'site_report', { p_from: from, p_to: to })
  if (!res.ok) { console.error('site_report failed', res.status, await res.text()); return answer(502, { code: 'report_failed' }) }
  return answer(200, await res.json())
}

export function handle(req: Request, deps: Deps): Promise<Response> {
  const now = (deps.now || Date.now)()
  if (req.method === 'POST') return record(req, deps, now)
  if (req.method === 'GET' || req.method === 'OPTIONS') return report(req, deps, now)
  return Promise.resolve(new Response(null, { status: 405 }))
}
