// Learning, finance, alert and video-call tables through the admin-data gateway (phase 2D, DATA-LOCKDOWN-SETUP.md).
//
// Admins reach every table below unchanged (handler.ts), except invoices: only the owner account (owner-access.ts). Students, teachers and the read-only viewer get the access listed in RULES:
//   read  'own'  rows whose owner column holds one of the person's own identifiers (gateway adds <owner>=in.(...))
//         'all'  every row (staff views such as cold-call results)
//   write methods allowed (POST = insert/upsert, PATCH, DELETE). With own (the default) inserted rows must name the person themselves,
//         and updates/deletes only reach their own rows. columns limits which fields may be written; values fixes allowed values.
// A person's identifiers: student = application id, students.id, student code (ACNHS-…), and their e-mail addresses; teacher = teachers.id
// and e-mail. The tables that are only read in public (reference data, live class links, call presence) are written here and read directly.

import type { Decision, GradeDeps } from './grade-access.ts'
import { columnsParamOk } from './columns-param.ts'

type Row = Record<string, unknown>
export type AppRole = 'student' | 'teacher' | 'viewer'
interface Access {
  read?: 'own' | 'all'
  write?: ('POST' | 'PATCH' | 'DELETE')[]
  own?: boolean
  columns?: string[]
  values?: Record<string, string[]>
  requireFilter?: string
}
// uuid: the owner column is a uuid (only uuid-shaped identifiers can be compared with it)
interface Rule { owner?: string; uuid?: boolean; student?: Access; teacher?: Access; viewer?: 'read' }

const OFFICE_FIELDS = ['status', 'reviewed_at', 'reviewed_by', 'admin_notes']

export const RULES: Record<string, Rule> = {
  // finance: a student sees their own invoices (nobody else's; the test viewer none) and attaches receipts; payments are recorded by create-payment-intent after Stripe confirms them
  invoices: { owner: 'student_id', student: { read: 'own', write: ['PATCH'], columns: ['payment_receipts', 'receipts_last_uploaded_at', 'receipts_viewed_at'] } },
  profile_update_requests: {
    owner: 'student_id',
    student: { read: 'own', write: ['POST'], columns: ['student_id', 'student_email', 'description', 'update_type', 'urgency', 'reason', 'form_data', 'supporting_documents_files', 'submitted_at', 'created_at', 'updated_at', 'status'], values: { status: ['pending', 'submitted'] } },
    viewer: 'read',
  },
  // portal alerts shown to a student
  portal_alert_impressions: { owner: 'student_id', uuid: true, student: { read: 'own', write: ['POST'] } },
  portal_alert_responses: { owner: 'student_id', uuid: true, student: { read: 'own', write: ['POST'] } },
  // notes: which notes a student may open (granted by admins) and their study progress
  published_notes: { owner: 'student_id', uuid: true, student: { read: 'own' }, viewer: 'read' },
  module_progress: { owner: 'student_id', uuid: true, student: { read: 'own', write: ['POST', 'PATCH'] }, viewer: 'read' },
  // practice tests (owner = the signed-in e-mail used by test.html)
  test_attempts: { owner: 'student_id', student: { read: 'own', write: ['POST'] }, teacher: { read: 'own', write: ['POST'] }, viewer: 'read' },
  saved_test_sessions: { owner: 'student_id', student: { read: 'own', write: ['POST', 'PATCH', 'DELETE'] }, teacher: { read: 'own', write: ['POST', 'PATCH', 'DELETE'] }, viewer: 'read' },
  test_grade_history: { owner: 'owner_id', student: { read: 'own', write: ['POST'] }, teacher: { read: 'all', write: ['POST'], own: false }, viewer: 'read' },
  // cold calls: the teacher records answers for the students they pick
  cold_call_sessions: { owner: 'teacher_email', teacher: { read: 'own', write: ['POST', 'PATCH'] } },
  cold_call_responses: { owner: 'student_id', student: { read: 'own' }, teacher: { read: 'all', write: ['POST'], own: false }, viewer: 'read' },
  // video calls (user id = application id for students, teachers.id for teachers)
  video_call_chat: { owner: 'user_id', student: { read: 'all', write: ['POST'], requireFilter: 'session_id' }, teacher: { read: 'all', write: ['POST'], requireFilter: 'session_id' } },
  video_call_activity_log: { owner: 'user_id', student: { write: ['POST'] }, teacher: { read: 'all', write: ['POST'] } },
  video_call_sessions: { owner: 'host_user_id', teacher: { write: ['POST', 'PATCH'] } },
  video_call_participants: { owner: 'participant_user_id', student: { write: ['POST', 'PATCH'] }, teacher: { write: ['POST', 'PATCH'] } },
  video_call_lobby: { owner: 'user_id', student: { write: ['POST'] }, teacher: { write: ['POST', 'PATCH'], own: false, columns: ['status', 'decided_at', 'session_id', 'session_code', 'user_id', 'user_name', 'user_role', 'user_email', 'requested_at'] } },
  // live test sessions run by a teacher (students follow them read-only)
  teacher_sessions: { teacher: { write: ['POST', 'PATCH', 'DELETE'], own: false } },
  // saved video overlays: a shared library for whoever hosts a class (admins and instructors); private, students never see it
  video_overlay_presets: {
    teacher: { read: 'all', write: ['POST', 'PATCH', 'DELETE'], own: false,
      columns: ['name', 'title', 'subtitle', 'title_align', 'logo', 'logo_scale', 'logo_x', 'logo_y', 'updated_at'] },
  },
  // camera-off pictures: each admin / instructor manages their own (owner_id = the id they join classes with); class participants
  // receive them from generate-livekit-token (action cameraOff), so nobody reads this table directly
  video_camera_off_images: { owner: 'owner_id', teacher: { read: 'own', write: ['POST', 'PATCH', 'DELETE'], columns: ['image', 'updated_at'] } },
  // reference data written by admins; signed-in users may only flag a question or count a video view
  test_questions: { student: { write: ['PATCH'], own: false, columns: ['is_flagged'] }, teacher: { write: ['PATCH'], own: false, columns: ['is_flagged'] } },
  video_library: { student: { write: ['PATCH'], own: false, columns: ['view_count'] }, teacher: { write: ['PATCH'], own: false, columns: ['view_count'] } },
  test_subjects: {}, test_topics: {}, test_configs: {}, group_course_schedule: {}, portal_alerts: {}, class_join_links: {}, registrations: {},
}
export const APP_TABLES = new Set(Object.keys(RULES))

// The Student Hub (notes, practice tests, live classes) closes when a student graduates: these tables then read as empty and refuse
// changes. What the student page itself shows (grades, invoices, requests, certificates, alerts, e-mail) stays open.
export const HUB_TABLES = new Set(['published_notes', 'module_progress', 'test_attempts', 'saved_test_sessions', 'test_grade_history', 'cold_call_responses',
  'video_call_chat', 'video_call_activity_log', 'video_call_participants', 'video_call_lobby', 'test_questions', 'video_library'])

const READ = new Set(['GET', 'HEAD'])
const refuse = (message: string, status = 403, code = 'forbidden'): Decision => ({ ok: false, status, code, message })
const idCache = new Map<string, { at: number; ids: string[]; graduated: boolean }>()
const ID_CACHE_MS = 60_000
export function clearAppCache(): void { idCache.clear() }

async function lookup(deps: GradeDeps, path: string): Promise<Row[] | null> {
  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return null
  try {
    const res = await deps.fetchFn(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
    if (!res.ok) return null
    const data = await res.json()
    return Array.isArray(data) ? data as Row[] : null
  } catch (_e) {
    return null
  }
}

// Everything that identifies this person in the owner columns (null: could not be looked up)
export async function ownIds(deps: GradeDeps, role: AppRole, subject: string, now: number, addresses: () => Promise<Set<string> | null>): Promise<string[] | null> {
  const key = `${role}:${subject}`
  const hit = idCache.get(key)
  if (hit && now - hit.at < ID_CACHE_MS) return hit.ids
  const ids = new Set<string>([subject])
  let graduated = false
  if (role === 'student') {
    const st = await lookup(deps, `students?select=id,student_id,email,status&application_id=eq.${subject}&limit=1`)
    if (st === null) return null
    graduated = String(st[0]?.status || '').toLowerCase() === 'graduated'
    for (const k of ['id', 'student_id', 'email']) if (st[0]?.[k]) ids.add(String(st[0][k]))
    const own = await addresses()
    if (own === null) return null
    own.forEach((a) => ids.add(a))
  } else if (role === 'teacher') {
    const t = await lookup(deps, `teachers?select=id,email&id=eq.${subject}&active=eq.true&limit=1`)
    if (t === null) return null
    if (!t.length) return []
    if (t[0].email) ids.add(String(t[0].email))
  }
  const list = [...ids].flatMap((v) => (v.includes('@') ? [v, v.toLowerCase()] : [v])).filter((v) => v && v.length <= 200 && !/[",()\\]/.test(v))
  const out = [...new Set(list)]
  idCache.set(key, { at: now, ids: out, graduated })
  return out
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const forColumn = (rule: Rule, ids: string[]) => (rule.uuid ? ids.filter((v) => UUID_RE.test(v)) : ids)
const inList = (ids: string[]) => `in.(${ids.map((v) => `"${v}"`).join(',')})`
const ownsValue = (ids: string[], v: unknown) => v != null && (ids.includes(String(v)) || ids.includes(String(v).toLowerCase()))

function rowsOf(body: ArrayBuffer | undefined): Row[] | null {
  if (!body || !body.byteLength) return null
  try {
    const v = JSON.parse(new TextDecoder().decode(body))
    const rows = Array.isArray(v) ? v : [v]
    if (!rows.length || rows.length > 50 || rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return null
    return rows as Row[]
  } catch (_e) {
    return null
  }
}

export async function appAccess(
  table: string, role: AppRole, subject: string, method: string, params: URLSearchParams, prefer: string,
  body: ArrayBuffer | undefined, deps: GradeDeps, now: number, addresses: () => Promise<Set<string> | null>,
): Promise<Decision | null> {
  const rule = RULES[table]
  if (!rule) return refuse('Not allowed')
  for (const v of params.getAll('select')) if (/[()]/.test(v)) return refuse('Embedded selects are not available for this account')
  if (!columnsParamOk(params, body)) return refuse('Not allowed')
  const read = READ.has(method)

  if (role === 'viewer') {
    if (!read || rule.viewer !== 'read') return read ? { ok: true, filters: [], empty: true } : refuse('This account is read-only')
    return { ok: true, filters: [] }
  }
  if (role === 'student' && HUB_TABLES.has(table)) {
    if (await ownIds(deps, role, subject, now, addresses) === null) return null
    if (idCache.get(`${role}:${subject}`)?.graduated) return read ? { ok: true, filters: [], empty: true } : refuse('The Student Hub is closed for graduates', 403, 'hub_closed')
  }
  const access = rule[role]
  if (!access) return read ? { ok: true, filters: [], empty: true } : refuse('Not allowed for this account')
  const own = access.own !== false && !!rule.owner

  if (read) {
    if (!access.read) return { ok: true, filters: [], empty: true }
    if (access.requireFilter && !params.has(access.requireFilter)) return refuse(`Ask for one ${access.requireFilter}`)
    if (access.read === 'all' || !rule.owner) return { ok: true, filters: [] }
    const all = await ownIds(deps, role, subject, now, addresses)
    if (all === null) return null
    const ids = forColumn(rule, all)
    return ids.length ? { ok: true, filters: [[rule.owner, inList(ids)]] } : { ok: true, filters: [], empty: true }
  }

  if (!access.write || !access.write.includes(method as 'POST')) return refuse('Not allowed for this account')
  const all = own || method === 'POST' ? await ownIds(deps, role, subject, now, addresses) : []
  if (all === null) return null
  const ids = forColumn(rule, all)
  const ownerFilter: [string, string][] = own ? [[rule.owner!, inList(ids)]] : []
  if (own && !ids.length) return refuse('Not allowed for this account')
  if (method === 'DELETE') return { ok: true, filters: ownerFilter }

  const rows = rowsOf(body)
  if (!rows) return refuse('Invalid request body', 400, 'bad_request')
  for (const r of rows) {
    const keys = Object.keys(r)
    if (access.columns) {
      const bad = keys.filter((k) => !access.columns!.includes(k) && !(method === 'POST' && k === rule.owner))
      if (bad.length) return refuse(`These fields can only be changed by the office: ${bad.join(', ')}`)
    } else if (keys.some((k) => OFFICE_FIELDS.includes(k) && table === 'profile_update_requests')) {
      return refuse('These fields are filled in by the office')
    }
    for (const [col, allowed] of Object.entries(access.values || {})) {
      if (col in r && r[col] != null && !allowed.includes(String(r[col]))) return refuse(`${col} cannot be set to this value`)
    }
    if (own && rule.owner && (method === 'POST' || rule.owner in r) && !ownsValue(ids, r[rule.owner])) {
      return refuse('You can only write your own records')
    }
  }
  if (method === 'PATCH') return { ok: true, filters: ownerFilter }

  // POST: an upsert must not take over somebody else's row through its conflict key
  const upsert = /resolution=(merge|ignore)-duplicates/.test(prefer)
  if (upsert && own && rule.owner) {
    const conflict = (params.get('on_conflict') || 'id').split(',').map((s) => s.trim()).filter(Boolean)
    if (!conflict.includes(rule.owner)) {
      for (const r of rows) {
        if (conflict.some((c) => r[c] == null)) continue
        const q = conflict.map((c) => `${encodeURIComponent(c)}=eq.${encodeURIComponent(String(r[c]))}`).join('&')
        const existing = await lookup(deps, `${table}?select=${encodeURIComponent(rule.owner)}&${q}&limit=1`)
        if (existing === null) return null
        if (existing.length && !ownsValue(ids, existing[0][rule.owner])) return refuse('You can only write your own records')
      }
    }
  }
  return { ok: true, filters: [] }
}
