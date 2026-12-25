// Server-side password checks for students/applicants and teachers.
//
// Replaces browser code that downloaded password hashes (and plain-text passwords) with the public key and compared them
// in the page. The pages now send the password (students: the same SHA-256 hash as before) here; the comparison happens with
// the service role and no secret is ever returned.
//
// Actions (no token; throttled per IP and per account):
//   student-verify          { applicationId, passwordHash, scope? }              -> { ok, match, hasCredentials, mustChange, token }
//   student-change-password { applicationId, currentPasswordHash, newPassword, scope? } -> { ok, token } | { ok:false, code:'bad_password' }
//   student-status          { applicationId, scope? }                            -> { ok, disabled }   (has an admin switched this access off?)
//     scope: 'portal' (default, the student portal) or 'application' (the application status page); a switched-off access answers
//     { ok:false, code:'account_disabled' | 'application_disabled' } instead of a session
//   teacher-verify          { teacherId, password }                              -> { ok, match }
//   student-login           { identifier, passwordHash, scope?, mode? }          -> { ok, match, mustChange, token, application, student }
//     The lookup by e-mail / username / reference number happens here (applicant-access.ts); the record is returned only after the
//     password matched. Unknown account and wrong password give the same answer. mode: 'portal' | 'application' | 'videocall'.
//   applicant-open          { control, dateOfBirth } or { applicationId, key }   -> { ok, token, application }
//     Follow-up forms (final-form, info-form, document upload) and e-mailed links (key = the application's verification code).
//     The token has the role 'applicant': for 2 hours it can read and edit that one application through the gateway, nothing else
//     (no e-mail, no grades). With form: 'questionnaire' (final-form) applicants who were not invited yet get code 'not_invited'.
//
// Action (signed session):
//   transcript-codes        { portalToken } (student) or { adminToken, studentId } (admin "view as student")
//                           -> { ok, codes: { standard, ministry, useval }, fingerprints: { standard, ministry, useval }, issueDate }
//     The codes printed and encoded in the QR of the three transcript layouts. One record per student and layout is created on the
//     server and then reused on every visit; when the student's GPA/credits change, the old record is marked 'superseded' (so an
//     outdated printout no longer verifies as current) and a new one is issued. Browsers can no longer write to public.transcripts.
//     Each record stores content_hash (SHA-256 of the canonical academic record from the grade tables) and document_fingerprint
//     (SHA-256 of code, layout, issue date and content_hash); the fingerprint is printed on the transcript and checked by
//     public.verify_transcript_document (supabase/transcripts-fingerprint.sql). Any change to the record supersedes the old codes.
//
// Secrets: PORTAL_AUTH_ORIGINS (optional, comma list; default = the site + local dev origins)
// Provided by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { checkPrehashed, hashSecret, sha256Hex, verifyStoredPassword } from '../_shared/password.ts'
import { signPortalToken, verifyPortalToken } from '../_shared/send-policy.ts'
import { verifyAdminToken } from '../_shared/admin-token.ts'
import { applicantSummary, findApplication, type LoginMode, linkedStudent, normalizeControl, normalizeDob, NOT_INVITED_MESSAGE, OPEN_COLUMNS, recordDobs, withoutFiles } from './applicant-access.ts'

export type Env = (name: string) => string | undefined

export interface Deps {
  env: Env
  fetchFn: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

type Row = Record<string, unknown>

const MAX_BODY_BYTES = 64 * 1024
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HASH_RE = /^[0-9a-f]{64}$/i
const DEFAULT_ORIGINS = ['https://www.acnhs.am', 'https://acnhs.am', 'http://localhost:8000', 'http://127.0.0.1:8000', 'null']
const failures = new Map<string, number[]>()

function allowedOrigins(env: Env): string[] {
  const configured = env('PORTAL_AUTH_ORIGINS')
  return configured ? configured.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_ORIGINS
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const ok = origin !== null && allowedOrigins(env).includes(origin)
  return {
    'Access-Control-Allow-Origin': ok ? origin! : 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  }
}

function reply(body: unknown, status: number, cors: Record<string, string>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } })
}

function clientIp(req: Request): string {
  return (req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || 'unknown').split(',')[0].trim()
}

function throttled(key: string, limit: number, now: number): boolean {
  const recent = (failures.get(key) || []).filter((t) => now - t < 10 * 60_000)
  failures.set(key, recent)
  return recent.length >= limit
}

function noteFailure(key: string, now: number): void {
  failures.set(key, [...(failures.get(key) || []), now])
}

async function rest(deps: Deps, path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: unknown }> {
  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return { ok: false, status: 503, data: { message: 'Database access is not configured' } }
  const res = await deps.fetchFn(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers || {}) },
    signal: AbortSignal.timeout(15_000),
  })
  let data: unknown = null
  try { data = await res.json() } catch (_e) { /* empty body */ }
  return { ok: res.ok, status: res.status, data }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})

// The stored value a student password is compared against (salted slow hash, or an old bare SHA-256): the private table first, then
// (only until the columns are emptied) the places login.html used to look in applications
async function storedStudentHash(deps: Deps, applicationId: string): Promise<{ hash: string; mustChange: boolean; fromSecrets: boolean; lookupFailed: boolean }> {
  const sec = await rest(deps, `application_secrets?select=password_hash,must_change&application_id=eq.${applicationId}&limit=1`)
  if (sec.ok && Array.isArray(sec.data) && sec.data.length && str(obj(sec.data[0]).password_hash)) {
    return { hash: str(obj(sec.data[0]).password_hash), mustChange: obj(sec.data[0]).must_change === true, fromSecrets: true, lookupFailed: false }
  }
  const app = await rest(deps, `applications?select=password_hash,payload&id=eq.${applicationId}&limit=1`)
  if (!app.ok) return { hash: '', mustChange: false, fromSecrets: false, lookupFailed: true }
  const row = obj(Array.isArray(app.data) && app.data.length ? app.data[0] : {})
  const p = obj(row.payload)
  const portal = obj(p.studentPortal)
  const found =
    str(row.password_hash) || str(p.passwordHash) || str(p.password_hash) || str(portal.passwordHash) ||
    str(obj(portal.credentials).passwordHash) || str(obj(p.studentCredentials).passwordHash) ||
    str(obj(p.portalCredentials).passwordHash) || str(obj(p.credentials).passwordHash) || str(obj(p.applicationCredentials).passwordHash) ||
    str(obj(p.credentials).password_hash)
  return { hash: found, mustChange: false, fromSecrets: false, lookupFailed: false }
}

// Which of this student's accesses has an admin switched off? null when the database could not be asked. A database that does not
// have the columns yet (supabase/student-login-disable.sql not run) counts as "nothing disabled".
//   portal       the student portal sign-in            application   the application status sign-in
async function accessFlags(deps: Deps, applicationId: string): Promise<{ portal: boolean; application: boolean } | null> {
  const r = await rest(deps, `application_secrets?select=login_disabled,application_view_disabled&application_id=eq.${applicationId}&limit=1`)
  if (!r.ok) return str(obj(r.data).code) === '42703' ? { portal: false, application: false } : null
  const row = obj(Array.isArray(r.data) && r.data.length ? r.data[0] : {})
  return { portal: row.login_disabled === true, application: row.application_view_disabled === true }
}

const scopeOf = (body: Record<string, unknown>): 'portal' | 'application' => (body.scope === 'application' ? 'application' : 'portal')

const DISABLED_MESSAGE = {
  portal: 'Your student portal access has been disabled. Please contact the administration.',
  application: 'Access to your application status has been disabled. Please contact the administration.',
}

const DEFAULT_PASSWORD_RE = /^welcome\d{4}!$/i

// SHA-256 (what the pages send) of the old shared default password Welcome<year>! for every year it could have been issued. Everyone
// knew it, so it no longer opens an account (nor lets anyone set a new password with it): an admin resets those accounts.
let defaultHashes: Set<string> | null = null
async function isSharedDefault(given: string): Promise<boolean> {
  if (!defaultHashes) {
    const list: string[] = []
    for (let y = 2015; y <= 2040; y++) for (const w of ['Welcome', 'welcome', 'WELCOME']) list.push(await sha256Hex(`${w}${y}!`))
    defaultHashes = new Set(list)
  }
  return defaultHashes.has(given)
}
const DEFAULT_BLOCKED = 'This account still uses the old shared default password, which is no longer accepted for security reasons. Please contact the admissions office (admissions@acnhs.am) to receive a new password.'

const TRANSCRIPT_TYPES = [
  { key: 'standard', type: 'standard' },
  { key: 'ministry', type: 'ministry' },
  { key: 'useval', type: 'us-evaluation' },
] as const
const STUDENT_ID_RE = /^[A-Za-z0-9-]{3,40}$/

function randomCode(studentId: string, year: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  return `TR-${year}-${studentId}-${hex}`
}

// One field of a canonical record line (separators and line breaks cannot be smuggled in to make two records hash alike)
const canon = (v: unknown): string => (v == null ? '' : String(v)).replace(/[|\r\n]+/g, ' ').trim()

// GPA and earned credits computed on the server from the grade tables (completed courses only, transfer credit included), and the
// SHA-256 of the canonical academic record: any change to a course, grade, credit, the name, date of birth or programme changes it
async function academicRecord(deps: Deps, student: Row): Promise<{ gpa: number | null; credits: number; contentHash: string } | null> {
  const [g, t] = await Promise.all([
    rest(deps, `student_grades?select=course_code,course_name,credits,grade,letter_grade,grade_points,term,academic_year&student_id=eq.${encodeURIComponent(str(student.id))}`),
    rest(deps, `transfer_credits?select=institution_name,course_code,course_name,credits,grade,letter_grade,grade_points,term_completed,year_completed&status=eq.approved&student_id=eq.${encodeURIComponent(str(student.student_id))}`),
  ])
  if (!g.ok || !t.ok) return null
  let credits = 0
  let quality = 0
  const courses: string[] = []
  const transfers: string[] = []
  for (const r of (Array.isArray(g.data) ? g.data : []) as Row[]) {
    const letter = String(r.letter_grade || r.grade || '').toUpperCase()
    courses.push(['course', r.term, r.academic_year, r.course_code, r.course_name, r.credits, letter, r.grade_points].map(canon).join('|'))
    if (letter === 'IP' || letter === 'IN PROGRESS' || !letter) continue
    const c = Number(r.credits) || 0
    credits += c
    quality += c * (Number(r.grade_points) || 0)
  }
  for (const r of (Array.isArray(t.data) ? t.data : []) as Row[]) {
    transfers.push(['transfer', r.institution_name, r.term_completed, r.year_completed, r.course_code, r.course_name, r.credits,
      String(r.letter_grade || r.grade || '').toUpperCase(), r.grade_points].map(canon).join('|'))
    const c = Number(r.credits) || 0
    credits += c
    quality += c * (Number(r.grade_points) || 0)
  }
  const gpa = credits > 0 ? Math.round((quality / credits) * 100) / 100 : null
  credits = Math.round(credits * 10) / 10
  const lines = [
    'ACNHS-ACADEMIC-RECORD-v1',
    `student_id=${canon(student.student_id)}`,
    `name=${canon(student.full_name)}`,
    `date_of_birth=${canon(student.date_of_birth)}`,
    `program=${canon(student.program)}`,
    ...courses.sort(),
    ...transfers.sort(),
    `credits_earned=${credits.toFixed(1)}`,
    `cumulative_gpa=${gpa == null ? '' : gpa.toFixed(2)}`,
  ]
  return { gpa, credits, contentHash: (await sha256Hex(lines.join('\n'))).toUpperCase() }
}

// The fingerprint printed on the transcript and carried in its QR: binds the code, layout and issue date to the record content
async function documentFingerprint(code: string, type: string, issueDate: string, contentHash: string): Promise<string> {
  return (await sha256Hex(['ACNHS-TRANSCRIPT-v1', `code=${code}`, `type=${type}`, `issue_date=${issueDate}`, `content=${contentHash}`].join('\n'))).toUpperCase()
}

async function issueTranscriptCodes(deps: Deps, student: Row, now: number): Promise<{ codes: Record<string, string>; fingerprints: Record<string, string>; issueDate: string } | null> {
  const studentId = str(student.student_id)
  const totals = await academicRecord(deps, student)
  if (!totals) return null
  const existing = await rest(deps, `transcripts?select=id,verification_code,transcript_type,issue_date,cumulative_gpa,total_credits,content_hash,document_fingerprint&student_id=eq.${encodeURIComponent(studentId)}&status=eq.valid&order=created_at.desc`)
  if (!existing.ok) return null
  const rows = (Array.isArray(existing.data) ? existing.data : []) as Row[]
  const codes: Record<string, string> = {}
  const fingerprints: Record<string, string> = {}
  let issueDate = ''
  const today = new Date(now).toISOString().slice(0, 10)
  const year = new Date(now).getUTCFullYear()

  for (const v of TRANSCRIPT_TYPES) {
    const mine = rows.filter((r) => r.transcript_type === v.type)
    const current = mine[0]
    // A record issued before fingerprints existed is compared on its totals and then bound to the current content
    const same = current && (str(current.content_hash)
      ? str(current.content_hash) === totals.contentHash
      : Number(current.total_credits ?? -1) === totals.credits &&
        (current.cumulative_gpa == null ? totals.gpa == null : Number(current.cumulative_gpa) === totals.gpa))
    // Older duplicates (and a record whose grades are out of date) stop verifying as current
    const stale = mine.slice(same ? 1 : 0).map((r) => str(r.id)).filter((id) => UUID_RE.test(id))
    if (stale.length) {
      await rest(deps, `transcripts?id=in.(${stale.join(',')})`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'superseded', updated_at: new Date(now).toISOString() }) })
    }
    if (same) {
      const code = str(current.verification_code)
      let fp = str(current.document_fingerprint)
      if (!str(current.content_hash) || !fp) {
        fp = await documentFingerprint(code, v.type, str(current.issue_date), totals.contentHash)
        const bound = await rest(deps, `transcripts?id=eq.${str(current.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ content_hash: totals.contentHash, document_fingerprint: fp, updated_at: new Date(now).toISOString() }) })
        if (!bound.ok) return null
      }
      codes[v.key] = code
      fingerprints[v.key] = fp
      issueDate = issueDate || str(current.issue_date)
      continue
    }
    let saved: Row | null = null
    for (let attempt = 0; attempt < 5 && !saved; attempt++) {
      const code = randomCode(studentId, year)
      const res = await rest(deps, 'transcripts', {
        method: 'POST',
        body: JSON.stringify([{
          verification_code: code,
          student_id: studentId,
          student_name: str(student.full_name) || 'Student',
          date_of_birth: str(student.date_of_birth) || null,
          program: str(student.program) || 'Nursing',
          transcript_type: v.type,
          status: 'valid',
          cumulative_gpa: totals.gpa,
          total_credits: totals.credits,
          issue_date: today,
          content_hash: totals.contentHash,
          document_fingerprint: await documentFingerprint(code, v.type, today, totals.contentHash),
          metadata: { issued_by: 'portal-auth' },
        }]),
      })
      if (res.ok && Array.isArray(res.data) && res.data.length) saved = obj(res.data[0])
      else if (res.status !== 409) return null   // only a duplicate code is retried
    }
    if (!saved) return null
    codes[v.key] = str(saved.verification_code)
    fingerprints[v.key] = str(saved.document_fingerprint)
    issueDate = issueDate || str(saved.issue_date)
  }
  return { codes, fingerprints, issueDate: issueDate || today }
}

export async function handlePortalAuth(req: Request, deps: Deps): Promise<Response> {
  const { env } = deps
  const now = (deps.now || Date.now)()
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const origin = req.headers.get('Origin')
  const cors = corsHeaders(origin, env)

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ ok: false, error: 'Method not allowed' }, 405, cors)
  if (origin !== null && !allowedOrigins(env).includes(origin)) return reply({ ok: false, code: 'forbidden_origin', error: 'Origin not allowed' }, 403, cors)
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY_BYTES) return reply({ ok: false, code: 'too_large', error: 'Request too large' }, 413, cors)

  let body: Record<string, unknown>
  try { body = await req.json() } catch (_e) { return reply({ ok: false, code: 'bad_request', error: 'Invalid JSON body' }, 400, cors) }
  if (!body || typeof body !== 'object' || typeof body.action !== 'string') return reply({ ok: false, code: 'bad_request', error: 'action is required' }, 400, cors)

  const ip = clientIp(req)
  const keyIp = `ip:${ip}`
  const tooMany = () => reply({ ok: false, code: 'too_many_attempts', error: 'Too many sign-in attempts. Please wait a few minutes.' }, 429, cors, { 'Retry-After': '300' })

  const secretOf = (): string | null => { const s = env('ADMIN_TOKEN_SECRET'); return s && s.length >= 32 ? s : null }

  // The password check shared by student-verify, student-change-password and student-login. A Response is an answer to send as is.
  const checkStudent = async (applicationId: string, given: string, scope: 'portal' | 'application', _action: unknown):
    Promise<Response | { hash: string; match: boolean; mustChange: boolean; canSign: boolean }> => {
      const keyId = `app:${applicationId}|${ip}`

      const { hash, mustChange, fromSecrets, lookupFailed } = await storedStudentHash(deps, applicationId)
      if (lookupFailed) return reply({ ok: false, code: 'auth_unavailable', error: 'Authentication service unavailable. Please try again.' }, 503, cors)
      const check = hash ? await checkPrehashed(given, hash) : { match: false, legacy: false }
      const match = check.match
      if (!match && hash) { noteFailure(keyId, now); noteFailure(keyIp, now); await sleep(300) }

      // The password is right: an old bare SHA-256 is replaced by a salted, slow hash (a failure here must not block the sign-in)
      if (match && check.legacy) {
        try {
          await rest(deps, 'application_secrets?on_conflict=application_id', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify([{ application_id: applicationId, password_hash: await hashSecret(given), ...(fromSecrets ? {} : { source: 'server' }) }]),
          })
        } catch (_e) { /* converted next time */ }
      }

      if (match && await isSharedDefault(given)) {
        return reply({ ok: false, code: 'default_password_blocked', error: DEFAULT_BLOCKED }, 403, cors)
      }

      // A correct password is not enough once an admin has switched this access off: no token, no sign-in
      let portalOff = false
      if (match) {
        const flags = await accessFlags(deps, applicationId)
        if (flags === null) return reply({ ok: false, code: 'auth_unavailable', error: 'Authentication service unavailable. Please try again.' }, 503, cors)
        if (flags[scope]) return reply({ ok: false, code: scope === 'portal' ? 'account_disabled' : 'application_disabled', error: DISABLED_MESSAGE[scope] }, 403, cors)
        portalOff = flags.portal
      }

      const secret = secretOf()
      // The token also lets a student use the portal's e-mail features, so a student whose portal is off never gets one (not even through the application sign-in)
      const canSign = !!secret && !portalOff

      return { hash, match, mustChange: match && mustChange, canSign }
  }

  // A session for this student: the full student token, or, for the application status page of a student whose portal is
  // switched off, an applicant token (that one application only, no e-mail)
  const sessionToken = async (applicationId: string, canSign: boolean, scope: 'portal' | 'application'): Promise<string | undefined> => {
    const secret = secretOf()
    if (!secret) return undefined
    if (canSign) return await signPortalToken(secret, { id: applicationId, role: 'student' })
    return scope === 'application' ? await signPortalToken(secret, { id: applicationId, role: 'applicant' }, 8 * 60 * 60, now) : undefined
  }

  switch (body.action) {
    case 'student-status': {
      const applicationId = str(body.applicationId)
      if (!UUID_RE.test(applicationId)) return reply({ ok: false, code: 'bad_request', error: 'applicationId is required' }, 400, cors)
      const keyStatus = `status:${ip}`
      if (throttled(keyStatus, 120, now)) return tooMany()
      noteFailure(keyStatus, now)   // counts every call (kept apart from the sign-in counters), so one address cannot hammer this endpoint
      const flags = await accessFlags(deps, applicationId)
      if (flags === null) return reply({ ok: false, code: 'auth_unavailable', error: 'Authentication service unavailable. Please try again.' }, 503, cors)
      return reply({ ok: true, disabled: flags[scopeOf(body)] }, 200, cors)
    }

    case 'student-login': {
      const identifier = str(body.identifier).trim()
      const given = str(body.passwordHash).trim().toLowerCase()
      const mode: LoginMode = body.mode === 'application' || body.mode === 'videocall' ? body.mode : 'portal'
      if (!identifier || identifier.length > 200 || !HASH_RE.test(given)) return reply({ ok: false, code: 'bad_request', error: 'identifier and password hash are required' }, 400, cors)
      const keyWho = `login:${identifier.toLowerCase()}|${ip}`
      if (throttled(keyWho, 8, now) || throttled(keyIp, 60, now)) return tooMany()
      const found = await findApplication((path, init) => rest(deps, path, init), identifier, mode)
      if (found === undefined) return reply({ ok: false, code: 'auth_unavailable', error: 'Authentication service unavailable. Please try again.' }, 503, cors)
      const applicationId = found ? str(found.id) : ''
      if (!found || !UUID_RE.test(applicationId)) {
        // Same answer and about the same delay as a wrong password: the page cannot tell which accounts exist
        noteFailure(keyWho, now); noteFailure(keyIp, now); await sleep(300)
        return reply({ ok: true, match: false }, 200, cors)
      }
      const scope = mode === 'application' ? 'application' : 'portal'
      const v = await checkStudent(applicationId, given, scope, 'student-verify')
      if (v instanceof Response) return v
      if (!v.match) { noteFailure(keyWho, now); return reply({ ok: true, match: false }, 200, cors) }
      const student = await linkedStudent((path, init) => rest(deps, path, init), found)
      const token = !v.mustChange ? await sessionToken(applicationId, v.canSign, scope) : undefined
      return reply({ ok: true, match: true, hasCredentials: true, mustChange: v.mustChange, application: withoutFiles(found), student, ...(token ? { token } : {}) }, 200, cors)
    }

    case 'applicant-open': {
      const keyOpen = `open:${ip}`
      if (throttled(keyOpen, 30, now)) return tooMany()
      const secret = secretOf()
      if (!secret) return reply({ ok: false, code: 'auth_unavailable', error: 'Authentication is not configured' }, 503, cors)
      let row: Record<string, unknown> | null = null
      const control = normalizeControl(body.control)
      const applicationId = str(body.applicationId)
      if (control) {
        const dob = normalizeDob(body.dateOfBirth)
        if (!dob) return reply({ ok: false, code: 'bad_request', error: 'Enter your date of birth' }, 400, cors)
        const keyCtrl = `open:${control}|${ip}`
        if (throttled(keyCtrl, 6, now)) return tooMany()
        const r = await rest(deps, `applications?select=${OPEN_COLUMNS}&control_number=eq.${encodeURIComponent(control)}&limit=2`)
        if (!r.ok) return reply({ ok: false, code: 'auth_unavailable', error: 'The application service is unavailable. Please try again.' }, 503, cors)
        const rows = Array.isArray(r.data) ? r.data as Record<string, unknown>[] : []
        row = rows.length === 1 && recordDobs(rows[0]).has(dob) ? rows[0] : null
        if (!row) {
          noteFailure(keyCtrl, now); noteFailure(keyOpen, now); await sleep(300)
          return reply({ ok: false, code: 'not_found', error: 'No application matches this control number and date of birth.' }, 404, cors)
        }
        const flags = await accessFlags(deps, str(row.id))
        if (flags?.application) return reply({ ok: false, code: 'application_disabled', error: DISABLED_MESSAGE.application }, 403, cors)
      } else if (UUID_RE.test(applicationId) && /^[A-Za-z0-9-]{4,80}$/.test(str(body.key))) {
        const r = await rest(deps, `applications?select=${OPEN_COLUMNS}&id=eq.${applicationId}&limit=1`)
        if (!r.ok) return reply({ ok: false, code: 'auth_unavailable', error: 'The application service is unavailable. Please try again.' }, 503, cors)
        const found = Array.isArray(r.data) && r.data.length ? r.data[0] as Record<string, unknown> : null
        row = found && str(found.verification_hash) && str(found.verification_hash) === str(body.key) ? found : null
        if (!row) {
          noteFailure(keyOpen, now); await sleep(300)
          return reply({ ok: false, code: 'not_found', error: 'This link is not valid any more.' }, 404, cors)
        }
      } else {
        return reply({ ok: false, code: 'bad_request', error: 'control and dateOfBirth (or applicationId and key) are required' }, 400, cors)
      }
      if (body.form === 'questionnaire' && !row.questionnaire_invited_at) return reply({ ok: false, code: 'not_invited', error: NOT_INVITED_MESSAGE }, 403, cors)
      const token = await signPortalToken(secret, { id: str(row.id), role: 'applicant' }, 2 * 60 * 60, now)
      return reply({ ok: true, token, application: applicantSummary(row) }, 200, cors)
    }

    case 'student-verify':
    case 'student-change-password': {
      const applicationId = str(body.applicationId)
      const given = str(body.action === 'student-verify' ? body.passwordHash : body.currentPasswordHash).trim().toLowerCase()
      if (!UUID_RE.test(applicationId) || !HASH_RE.test(given)) return reply({ ok: false, code: 'bad_request', error: 'applicationId and password hash are required' }, 400, cors)
      const keyId = `app:${applicationId}|${ip}`
      if (throttled(keyId, 8, now) || throttled(keyIp, 60, now)) return tooMany()
      const v = await checkStudent(applicationId, given, scopeOf(body), body.action)
      if (v instanceof Response) return v
      const { hash, match, mustChange, canSign } = v

      if (body.action === 'student-verify') {
        // A student who still has an admin-set/default password must create their own first: no session token until then
        // (a signed token proves who this student is to other functions, e.g. send-email)
        const token = match && !mustChange ? await sessionToken(applicationId, canSign, scopeOf(body)) : undefined
        return reply({ ok: true, match, hasCredentials: !!hash, mustChange: match && mustChange, ...(token ? { token } : {}) }, 200, cors)
      }

      if (!hash) return reply({ ok: false, code: 'no_credentials', error: 'This account has no password yet' }, 400, cors)
      if (!match) return reply({ ok: false, code: 'bad_password', error: 'Current password is incorrect' }, 401, cors)
      const newPassword = str(body.newPassword)
      if (newPassword.length < 8 || newPassword.length > 200) return reply({ ok: false, code: 'bad_request', error: 'New password must be 8-200 characters' }, 400, cors)
      if (DEFAULT_PASSWORD_RE.test(newPassword)) return reply({ ok: false, code: 'weak_password', error: 'Please choose a password of your own, not the default one' }, 400, cors)
      const newSha = await sha256Hex(newPassword)
      if (newSha === given) return reply({ ok: false, code: 'same_password', error: 'The new password must be different from the current one' }, 400, cors)

      // Stored salted and slow. The plain text is not kept for passwords students choose themselves.
      const saved = await rest(deps, 'application_secrets?on_conflict=application_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ application_id: applicationId, password_hash: await hashSecret(newSha), plain_password: null, must_change: false, source: 'server', updated_at: new Date(now).toISOString() }]),
      })
      if (!saved.ok) return reply({ ok: false, code: 'db_error', error: 'Could not save the new password' }, 502, cors)

      // Keep the flags the portal shows (payload.credentials.*) without touching anything else in the payload
      const cur = await rest(deps, `applications?select=payload&id=eq.${applicationId}&limit=1`)
      if (cur.ok && Array.isArray(cur.data) && cur.data.length) {
        const payload = obj(obj(cur.data[0]).payload)
        const credentials = { ...obj(payload.credentials), default_password: false, must_change_password: false, password_last_changed: new Date(now).toISOString() }
        await rest(deps, `applications?id=eq.${applicationId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ payload: { ...payload, credentials } }) })
      }
      const token = await sessionToken(applicationId, canSign, scopeOf(body))
      return reply({ ok: true, ...(token ? { token } : {}) }, 200, cors)
    }

    case 'teacher-verify': {
      const teacherId = str(body.teacherId)
      const password = str(body.password)
      if (!UUID_RE.test(teacherId) || !password || password.length > 500) return reply({ ok: false, code: 'bad_request', error: 'teacherId and password are required' }, 400, cors)
      const keyId = `teacher:${teacherId}|${ip}`
      if (throttled(keyId, 8, now) || throttled(keyIp, 60, now)) return tooMany()
      const r = await rest(deps, `teachers?select=password_hash&id=eq.${teacherId}&active=eq.true&limit=1`)
      if (!r.ok) return reply({ ok: false, code: 'auth_unavailable', error: 'Authentication service unavailable. Please try again.' }, 503, cors)
      const stored = Array.isArray(r.data) && r.data.length ? str(obj(r.data[0]).password_hash) : ''
      const match = await verifyStoredPassword(password, stored)
      if (!match) { noteFailure(keyId, now); noteFailure(keyIp, now); await sleep(300) }
      // A password that was still stored as plain text (or an older hash) is re-saved as a salted, slow hash the first time it is used
      if (match && !stored.startsWith('p2:')) {
        await rest(deps, `teachers?id=eq.${teacherId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ password_hash: await hashSecret(password) }) })
      }
      const tsecret = env('ADMIN_TOKEN_SECRET')
      const ttoken = match && tsecret && tsecret.length >= 32 ? await signPortalToken(tsecret, { id: teacherId, role: 'teacher' }) : undefined
      return reply({ ok: true, match, ...(ttoken ? { token: ttoken } : {}) }, 200, cors)
    }

    case 'transcript-codes': {
      const keyTx = `transcript:${ip}`
      if (throttled(keyTx, 60, now)) return tooMany()
      noteFailure(keyTx, now)
      const secret = env('ADMIN_TOKEN_SECRET')
      if (!secret || secret.length < 32) return reply({ ok: false, code: 'auth_unavailable', error: 'Authentication is not configured' }, 503, cors)
      const select = 'select=id,student_id,application_id,full_name,program,date_of_birth'
      let student: Row | null = null
      const portal = await verifyPortalToken(secret, str(body.portalToken) || null, now)
      if (portal && portal.role === 'student' && UUID_RE.test(portal.sub)) {
        const r = await rest(deps, `students?${select}&application_id=eq.${portal.sub}&limit=1`)
        if (!r.ok) return reply({ ok: false, code: 'db_error', error: 'Could not load the student record' }, 502, cors)
        student = Array.isArray(r.data) && r.data.length ? obj(r.data[0]) : null
        if (student) {
          const flags = await accessFlags(deps, portal.sub)
          if (flags?.portal) return reply({ ok: false, code: 'account_disabled', error: DISABLED_MESSAGE.portal }, 403, cors)
        }
      } else {
        const admin = await verifyAdminToken(secret, str(body.adminToken) || null, now)
        const wanted = str(body.studentId).trim()
        if (!admin || !UUID_RE.test(admin.sub) || !STUDENT_ID_RE.test(wanted)) return reply({ ok: false, code: 'unauthorized', error: 'Please sign in again' }, 401, cors)
        const a = await rest(deps, `admin_users?select=id&id=eq.${admin.sub}&status=eq.active&limit=1`)
        if (!a.ok || !Array.isArray(a.data) || a.data.length !== 1) return reply({ ok: false, code: 'unauthorized', error: 'Please sign in again' }, 401, cors)
        const r = await rest(deps, `students?${select}&student_id=eq.${encodeURIComponent(wanted)}&limit=1`)
        if (!r.ok) return reply({ ok: false, code: 'db_error', error: 'Could not load the student record' }, 502, cors)
        student = Array.isArray(r.data) && r.data.length ? obj(r.data[0]) : null
      }
      if (!student || !STUDENT_ID_RE.test(str(student.student_id))) return reply({ ok: false, code: 'no_student', error: 'No enrolled student record was found' }, 404, cors)
      const issued = await issueTranscriptCodes(deps, student, now)
      if (!issued) return reply({ ok: false, code: 'db_error', error: 'Could not issue the transcript codes' }, 502, cors)
      return reply({ ok: true, ...issued }, 200, cors)
    }

    default:
      return reply({ ok: false, code: 'bad_request', error: 'Unknown action' }, 400, cors)
  }
}
