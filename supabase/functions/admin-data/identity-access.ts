// Who may use applications and students through the admin-data gateway (see DATA-LOCKDOWN-SETUP.md, phase 2B).
//
//   admin    everything (requests are replayed unchanged; decided in handler.ts)
//   student  their own application (id = token subject) and student record (application_id = subject): read, and change the fields
//            the portal and its forms edit. Never another person's record, never status / e-mail / username / credentials.
//   viewer   (test account) read-only
//   teacher  students on the rosters of their own course offerings, read-only; applications: nothing
//   applicant (2-hour session from a control number + date of birth, or an e-mailed link): like student, for that one application
//
// The scope is appended by the gateway (PostgREST ANDs every filter, so the page's own filters can only narrow it).

import { type Decision, type GradeDeps, teacherScope } from './grade-access.ts'

// application_light / application_documents: the application without its embedded files, and the list of its documents (views; read-only
// for everyone, admins included)
export const READ_ONLY_VIEWS = new Set(['application_light', 'application_documents'])
export const IDENTITY_TABLES = new Set(['applications', 'students', ...READ_ONLY_VIEWS])

// Columns a signed-in student/applicant may change on their own record
export const STUDENT_WRITABLE: Record<string, Set<string>> = {
  applications: new Set(['uploaded_documents', 'credentials_screenshot', 'applicant_name', 'applicant_name_armenian', 'date_of_birth', 'payload', 'active_student_response', 'card_number']),
  students: new Set(['metadata', 'full_name', 'date_of_birth', 'updated_at', 'card_number']),
}

const READ = new Set(['GET', 'HEAD'])
const refuse = (message: string, status = 403, code = 'forbidden'): Decision => ({ ok: false, status, code, message })

function bodyKeys(body: ArrayBuffer | undefined): string[] | null {
  if (!body || !body.byteLength) return []
  try {
    const v = JSON.parse(new TextDecoder().decode(body))
    const rows = Array.isArray(v) ? v : [v]
    if (rows.length !== 1 || !rows[0] || typeof rows[0] !== 'object' || Array.isArray(rows[0])) return null
    return Object.keys(rows[0])
  } catch (_e) {
    return null
  }
}

export async function identityAccess(
  table: string,
  role: 'student' | 'viewer' | 'teacher' | 'applicant',
  subject: string,
  method: string,
  params: URLSearchParams,
  body: ArrayBuffer | undefined,
  deps: GradeDeps,
  now: number,
): Promise<Decision | null> {
  const read = READ.has(method)
  // Embedded resources (select=*,other(*)) could reach other tables through a relationship
  for (const v of params.getAll('select')) if (/[()]/.test(v)) return refuse('Embedded selects are not available for this account')

  if (role === 'viewer') return read ? { ok: true, filters: [] } : refuse('This account is read-only')

  if (role === 'teacher') {
    if (!read) return refuse('Teachers cannot change student records')
    if (table !== 'students') return { ok: true, filters: [], empty: true }
    const scope = await teacherScope(deps, subject, now)
    if (scope === null) return null
    if (scope === 'inactive') return refuse('This teacher account is not active', 401, 'unauthorized')
    const ids = new Set<string>()
    for (const o of scope.offerings.values()) o.students.forEach((s) => ids.add(s))
    return ids.size ? { ok: true, filters: [['id', `in.(${[...ids].join(',')})`]] } : { ok: true, filters: [], empty: true }
  }

  // student / applicant: their own record only
  const own: [string, string] = table !== 'students' ? ['id', `eq.${subject}`] : ['application_id', `eq.${subject}`]
  if (read) return { ok: true, filters: [own] }
  if (method !== 'PATCH') return refuse('Not allowed')
  const keys = bodyKeys(body)
  if (keys === null) return refuse('Invalid request body', 400, 'bad_request')
  const allowed = STUDENT_WRITABLE[table]
  const bad = keys.filter((k) => !allowed.has(k))
  if (!keys.length || bad.length) return refuse(`These fields can only be changed by the Registrar: ${bad.join(', ') || '(none given)'}`)
  return { ok: true, filters: [own] }
}
