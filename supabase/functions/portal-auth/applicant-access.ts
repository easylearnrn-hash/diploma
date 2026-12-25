// Finding an applicant/student record on the server (phase 2C, DATA-LOCKDOWN-SETUP.md).
//
// The sign-in pages used to look the account up with the public key before the password was checked, which meant every
// application (names, contacts, passport data in payload) had to stay readable by anyone. The lookups now happen here:
//   student-login   identifier + password  -> the record is returned only after the password matched
//   applicant-open  control number + date of birth (follow-up forms), or application id + verification key (e-mailed links)
//                   -> a short applicant session limited to that one application

type Row = Record<string, unknown>
export type Rest = (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; data: unknown }>
export type LoginMode = 'portal' | 'application' | 'videocall'

// The status fields let application-status.html show the application at once, without a second request
export const APP_COLUMNS = 'id,reference_number,control_number,applicant_name,status,username,email,institutional_email,payload,' +
  'document_id,verification_hash,program,submission_date,status_message,status_updated_at,status_history,rfe_documents_requested,uploaded_documents,active_student_semester'
export const STUDENT_COLUMNS = 'id,student_id,application_id,email,metadata,full_name'
const INSTITUTIONAL_DOMAINS = ['@acnhs.am', '@student.acnhs.am', '@acnhs.edu', '@acnhs.edu.am']
// What a typed identifier may contain (no PostgREST operators, wildcards or list separators)
const IDENTIFIER_RE = /^[A-Za-z0-9._@+-]{2,120}$/
const PREFIX_RE = /^[a-z0-9._-]{1,80}$/

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const q = encodeURIComponent

// The same lookups, in the same order, the pages used to run in the browser (login.html, Videocall pages)
export function loginFilters(identifier: string, mode: LoginMode): string[] {
  const trimmed = identifier.trim()
  if (!IDENTIFIER_RE.test(trimmed)) return []
  const lower = trimmed.toLowerCase()
  if (mode === 'application') {
    const upper = trimmed.toUpperCase()
    const list = [`username=eq.${q(lower)}`, `username=eq.${q(trimmed)}`, `reference_number=eq.${q(upper)}`, `reference_number=eq.${q(trimmed)}`,
      `control_number=eq.${q(upper)}`, `control_number=eq.${q(trimmed)}`, `payload->>username=eq.${q(lower)}`, `payload->>username=eq.${q(trimmed)}`]
    return [...new Set(list)]
  }
  if (mode === 'videocall') return [`email=eq.${q(lower)}`, `username=eq.${q(lower)}`, `institutional_email=eq.${q(lower)}`, `payload->>institutionalEmail=eq.${q(lower)}`]
  const domain = INSTITUTIONAL_DOMAINS.find((d) => lower.endsWith(d))
  if (!domain) return []
  const list = [`username=eq.${q(lower)}`, `institutional_email=eq.${q(lower)}`, `email=eq.${q(lower)}`]
  const prefix = lower.slice(0, lower.length - domain.length)
  if (PREFIX_RE.test(prefix)) {
    list.push(`username=eq.${q(prefix)}`, `username=ilike.${q(prefix.replace(/_/g, '\\_') + '.%')}`, `payload->>username=ilike.${q(prefix.replace(/_/g, '\\_') + '%')}`)
  }
  return list
}

// The record without the base64 files and photo (up to ~10 MB), which no sign-in page uses
export function withoutFiles(app: Row): Row {
  const { documents: _documents, applicantPhoto: _photo, ...payload } = obj(app.payload)
  return { ...app, payload }
}

// The first application one of the lookups finds; undefined when the database could not be asked
export async function findApplication(rest: Rest, identifier: string, mode: LoginMode): Promise<Row | null | undefined> {
  for (const f of loginFilters(identifier, mode)) {
    const r = await rest(`applications?select=${APP_COLUMNS}&${f}&order=submission_date.desc.nullslast&limit=2`)
    if (!r.ok) {
      if (r.status >= 500 || r.status === 0) return undefined
      continue
    }
    const rows = Array.isArray(r.data) ? (r.data as Row[]) : []
    // The application-status page asked for exactly one match (maybeSingle); keep that
    if (mode === 'application' ? rows.length === 1 : rows.length >= 1) return rows[0]
  }
  return null
}

export async function linkedStudent(rest: Rest, app: Row): Promise<Row | null> {
  const id = str(app.id)
  const r = await rest(`students?select=${STUDENT_COLUMNS}&application_id=eq.${q(id)}&limit=1`)
  if (r.ok && Array.isArray(r.data) && r.data.length) return obj(r.data[0])
  const p = obj(app.payload)
  const code = str(p.studentId) || str(p.student_id) || str(obj(p.studentPortal).studentId)
  if (!/^[A-Za-z0-9-]{3,40}$/.test(code)) return null
  const s = await rest(`students?select=${STUDENT_COLUMNS}&student_id=eq.${q(code)}&limit=1`)
  return s.ok && Array.isArray(s.data) && s.data.length ? obj(s.data[0]) : null
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const pad = (n: number) => String(n).padStart(2, '0')
const valid = (y: number, m: number, d: number) => y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31

// A date of birth as YYYY-MM-DD: accepts 2003-02-12, 2003-02-12T00:00:00, "February 12, 2003", "12 February 2003",
// 12.02.2003 / 12/02/2003 (day first, Armenian usage) and 02/12/2003 only when the first number cannot be a day
export function normalizeDob(v: unknown): string {
  const s = str(v).trim().toLowerCase()
  if (!s) return ''
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`
  m = s.match(/^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/)
  if (m) {
    const mi = MONTHS.findIndex((n) => n.startsWith(m![1].slice(0, 3)))
    if (mi >= 0 && valid(+m[3], mi + 1, +m[2])) return `${m[3]}-${pad(mi + 1)}-${pad(+m[2])}`
  }
  m = s.match(/^(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{4})$/)
  if (m) {
    const mi = MONTHS.findIndex((n) => n.startsWith(m![2].slice(0, 3)))
    if (mi >= 0 && valid(+m[3], mi + 1, +m[1])) return `${m[3]}-${pad(mi + 1)}-${pad(+m[1])}`
  }
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  if (m) {
    const a = +m[1], b = +m[2], y = +m[3]
    if (b > 12 && valid(y, a, b)) return `${y}-${pad(a)}-${pad(b)}`
    if (valid(y, b, a)) return `${y}-${pad(b)}-${pad(a)}`
  }
  return ''
}

// Every date of birth the application carries (the column, and the form's payload fields)
export function recordDobs(row: Row): Set<string> {
  const p = obj(row.payload)
  const out = new Set<string>()
  for (const v of [row.date_of_birth, p.dateOfBirth, p.dob, p.birthDate, p.date_of_birth, obj(p.personalInfo).dateOfBirth]) {
    const d = normalizeDob(v)
    if (d) out.add(d)
  }
  return out
}

export function normalizeControl(v: unknown): string {
  const s = str(v).trim().toUpperCase()
  return /^[A-Z0-9-]{4,40}$/.test(s) ? s : ''
}

// What a follow-up form may show before anything else is loaded through the applicant session
export function applicantSummary(row: Row): Row {
  return {
    id: row.id, reference_number: row.reference_number, control_number: row.control_number, document_id: row.document_id ?? null,
    applicant_name: row.applicant_name, status: row.status,
  }
}

export const OPEN_COLUMNS = 'id,reference_number,control_number,document_id,applicant_name,status,date_of_birth,payload,verification_hash,questionnaire_invited_at'

// final-form.html is for invited applicants only (supabase/questionnaire-invitations.sql)
export const NOT_INVITED_MESSAGE = 'This form is not open for you yet. We will email you when it is time.'
