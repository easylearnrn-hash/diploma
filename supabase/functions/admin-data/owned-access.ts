// Questionnaires and student forms through the admin-data gateway (phase 2C, DATA-LOCKDOWN-SETUP.md).
//
//   enrollment_questionnaires  admin: everything. student / applicant: their own application's questionnaire (application_id =
//                              token subject): read, update, and add once invited (questionnaire_invited_at). viewer: read. teacher: nothing.
//   student_form_submissions   admin: everything. student: their own submissions (student_id is one of their ids): read, submit,
//                              add attachments. viewer: read. applicant / teacher: nothing.
// The scope is appended by the gateway; inserted rows must name the signed-in person themselves.

import type { Decision, GradeDeps } from './grade-access.ts'
import { columnsParamOk } from './columns-param.ts'

type Row = Record<string, unknown>
export const OWNED_TABLES = new Set(['enrollment_questionnaires', 'student_form_submissions'])
export type OwnedRole = 'student' | 'viewer' | 'teacher' | 'applicant'

const READ = new Set(['GET', 'HEAD'])
const refuse = (message: string, status = 403, code = 'forbidden'): Decision => ({ ok: false, status, code, message })
const NOTHING: Decision = { ok: true, filters: [], empty: true }

const QUESTIONNAIRE_COLUMNS = new Set(['application_id', 'control_number', 'document_id', 'questionnaire_data', 'created_at', 'updated_at'])
const FORM_ADMIN_COLUMNS = new Set(['id', 'admin_notes', 'reviewed_by', 'reviewed_at'])
const FORM_STUDENT_STATUS = new Set(['submitted', 'pending', ''])

function rowsOf(body: ArrayBuffer | undefined): Row[] | null {
  if (!body || !body.byteLength) return null
  try {
    const v = JSON.parse(new TextDecoder().decode(body))
    const rows = Array.isArray(v) ? v : [v]
    if (!rows.length || rows.length > 20 || rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return null
    return rows as Row[]
  } catch (_e) {
    return null
  }
}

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

export async function ownedAccess(
  table: string,
  role: OwnedRole,
  subject: string,
  method: string,
  params: URLSearchParams,
  body: ArrayBuffer | undefined,
  deps: GradeDeps,
): Promise<Decision | null> {
  const read = READ.has(method)
  for (const v of params.getAll('select')) if (/[()]/.test(v)) return refuse('Embedded selects are not available for this account')
  if (!columnsParamOk(params, body)) return refuse('Not allowed')
  if (role === 'viewer') return read ? { ok: true, filters: [] } : refuse('This account is read-only')
  if (role === 'teacher') return read ? NOTHING : refuse('Not allowed')

  if (table === 'enrollment_questionnaires') {
    const own: [string, string] = ['application_id', `eq.${subject}`]
    if (read) return { ok: true, filters: [own] }
    if (method === 'DELETE') return refuse('Not allowed')
    const rows = rowsOf(body)
    if (!rows) return refuse('Invalid request body', 400, 'bad_request')
    if (rows.some((r) => Object.keys(r).some((k) => !QUESTIONNAIRE_COLUMNS.has(k)))) return refuse('Unknown questionnaire fields')
    if (method === 'PATCH') {
      if (rows.length !== 1 || 'application_id' in rows[0] || 'control_number' in rows[0]) return refuse('Not allowed')
      return { ok: true, filters: [own] }
    }
    if (method !== 'POST') return refuse('Not allowed')
    // A new (or upserted) questionnaire must be this application's: its id and its control number
    const app = await lookup(deps, `applications?select=control_number,document_id,questionnaire_invited_at&id=eq.${subject}&limit=1`)
    if (app === null) return null
    const control = String(app[0]?.control_number || '')
    for (const r of rows) {
      if (String(r.application_id || '') !== subject) return refuse('A questionnaire can only be saved for your own application')
      if (r.control_number != null && String(r.control_number) !== control) return refuse('A questionnaire can only be saved for your own application')
    }
    if (!app[0]?.questionnaire_invited_at) return refuse('This form is not open for you yet. We will email you when it is time.', 403, 'not_invited')
    const conflict = params.get('on_conflict')
    if (conflict && !['control_number', 'application_id', 'id'].includes(conflict)) return refuse('Not allowed')
    return { ok: true, filters: [] }
  }

  // student_form_submissions: signed-in students only
  if (role !== 'student') return read ? NOTHING : refuse('Please sign in to the student portal')
  const st = await lookup(deps, `students?select=id,student_id&application_id=eq.${subject}&limit=1`)
  if (st === null) return null
  const ids = [subject, String(st[0]?.id || ''), String(st[0]?.student_id || '')].filter((v) => /^[A-Za-z0-9-]{3,60}$/.test(v))
  const own: [string, string] = ['student_id', `in.(${ids.join(',')})`]
  if (read) return { ok: true, filters: [own] }
  const rows = rowsOf(body)
  if (!rows) return refuse('Invalid request body', 400, 'bad_request')
  if (method === 'PATCH') {
    if (rows.length !== 1 || Object.keys(rows[0]).some((k) => k !== 'attachments' && k !== 'updated_at')) return refuse('Only attachments can be added to a submitted form')
    return { ok: true, filters: [own] }
  }
  if (method !== 'POST' || params.has('on_conflict')) return refuse('Not allowed')
  for (const r of rows) {
    if (!ids.includes(String(r.student_id || ''))) return refuse('A form can only be submitted in your own name')
    if (Object.keys(r).some((k) => FORM_ADMIN_COLUMNS.has(k))) return refuse('These fields are filled in by the office')
    if (!FORM_STUDENT_STATUS.has(String(r.status ?? ''))) return refuse('A new form starts as submitted')
  }
  return { ok: true, filters: [] }
}
