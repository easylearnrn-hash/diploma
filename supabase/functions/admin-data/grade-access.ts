// Role-based access to grade data through the admin-data gateway (see GRADES-RBAC-SETUP.md).
//
//   admin    everything (requests are replayed unchanged)
//   teacher  student_grades, student_grade_items: only the course offerings they are the instructor of (course_offerings.instructor_id)
//            and only for the students on that offering's roster (the members of the offering's group). They may read, enter,
//            change and remove those grades; offerings of a closed semester are read-only. grade_audit_log: read, same scope.
//            transfer_credits: never. attendance_records: read, record and correct, same scope and rules as grades.
//   student  read their own student_grades, student_grade_items, transfer_credits and attendance_records
//   viewer   (test account) read-only
//
// The scope is not taken from the request: the gateway appends its own filter (PostgREST ANDs every filter, so the page's own
// filters can only narrow it), checks every row a teacher writes, and refuses embedded selects that could reach other tables.

export type Env = (name: string) => string | undefined

export interface GradeDeps {
  env: Env
  fetchFn: typeof fetch
}

export type GradeRole = 'teacher' | 'student' | 'viewer'

export const GRADE_TABLES = new Set(['student_grades', 'student_grade_items', 'transfer_credits', 'grade_audit_log', 'attendance_records'])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const READ = new Set(['GET', 'HEAD'])
const MAX_ROWS = 500
const CACHE_MS = 20_000

type Row = Record<string, unknown>

export interface OfferingScope {
  code: string            // catalog course code
  writable: boolean       // false when the semester is closed
  students: Set<string>   // students.id of the offering's roster
}

export interface TeacherScope {
  teacher: { id: string; name: string; email: string }
  offerings: Map<string, OfferingScope>   // course_offerings.id -> scope
}

export type Decision =
  | { ok: true; filters: [string, string][]; empty?: boolean; actor?: Row }
  | { ok: false; status: number; code: string; message: string }

const refuse = (message: string, status = 403, code = 'forbidden'): Decision => ({ ok: false, status, code, message })

async function rows(deps: GradeDeps, path: string): Promise<Row[] | null> {
  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return null
  try {
    const res = await deps.fetchFn(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
    if (!res.ok) return null
    const data = await res.json()
    return Array.isArray(data) ? data : null
  } catch (_e) {
    return null
  }
}

// A value inside a PostgREST list or logic tree: quoted, so codes with spaces, commas or brackets stay one value
export const pgValue = (v: string): string => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const inList = (values: Iterable<string>): string => `(${[...values].map(pgValue).join(',')})`

const teacherCache = new Map<string, { at: number; scope: TeacherScope | 'inactive' }>()
const studentCache = new Map<string, { at: number; id: string; code: string } | { at: number; id: null; code: null }>()

export function clearGradeCaches(): void {
  teacherCache.clear()
  studentCache.clear()
}

// The offerings a teacher is the instructor of, with their rosters. null = the database could not be asked.
export async function teacherScope(deps: GradeDeps, teacherId: string, now: number): Promise<TeacherScope | 'inactive' | null> {
  const hit = teacherCache.get(teacherId)
  if (hit && now - hit.at < CACHE_MS) return hit.scope
  const t = await rows(deps, `teachers?select=id,full_name,email,active&id=eq.${encodeURIComponent(teacherId)}&limit=1`)
  if (t === null) return null
  if (t.length !== 1 || t[0].active !== true) {
    teacherCache.set(teacherId, { at: now, scope: 'inactive' })
    return 'inactive'
  }
  const scope: TeacherScope = { teacher: { id: teacherId, name: String(t[0].full_name || ''), email: String(t[0].email || '') }, offerings: new Map() }
  const offerings = await rows(deps, `course_offerings?select=id,status,semester_id&instructor_id=eq.${encodeURIComponent(teacherId)}&status=neq.cancelled`)
  if (offerings === null) return null
  if (offerings.length) {
    const ids = offerings.map((o) => String(o.id)).filter((i) => UUID_RE.test(i))
    const semIds = [...new Set(offerings.map((o) => String(o.semester_id)).filter((i) => UUID_RE.test(i)))]
    const [roster, sems] = await Promise.all([
      rows(deps, `course_offering_roster?select=offering_id,course_code,student_id&offering_id=in.(${ids.join(',')})`),
      semIds.length ? rows(deps, `academic_semesters?select=id,status&id=in.(${semIds.join(',')})`) : Promise.resolve([] as Row[]),
    ])
    if (roster === null || sems === null) return null
    const closed = new Set(sems.filter((x) => x.status === 'closed').map((x) => String(x.id)))
    for (const o of offerings) {
      scope.offerings.set(String(o.id), { code: '', writable: !closed.has(String(o.semester_id)), students: new Set() })
    }
    for (const r of roster) {
      const o = scope.offerings.get(String(r.offering_id))
      if (!o || !UUID_RE.test(String(r.student_id))) continue
      o.code = String(r.course_code || '')
      o.students.add(String(r.student_id))
    }
  }
  teacherCache.set(teacherId, { at: now, scope })
  return scope
}

async function studentOf(deps: GradeDeps, applicationId: string, now: number): Promise<{ id: string; code: string } | 'none' | null> {
  const hit = studentCache.get(applicationId)
  if (hit && now - hit.at < CACHE_MS) return hit.id ? { id: hit.id, code: hit.code! } : 'none'
  const r = await rows(deps, `students?select=id,student_id&application_id=eq.${encodeURIComponent(applicationId)}&limit=1`)
  if (r === null) return null
  if (r.length !== 1 || !UUID_RE.test(String(r[0].id))) {
    studentCache.set(applicationId, { at: now, id: null, code: null })
    return 'none'
  }
  const found = { id: String(r[0].id), code: String(r[0].student_id || '') }
  studentCache.set(applicationId, { at: now, ...found })
  return found
}

// The rows a teacher may see (all their offerings) or change (offerings of semesters that are not closed), as one PostgREST
// logic tree. Grades and the audit log are keyed by offering; grade items by course code.
function teacherFilter(scope: TeacherScope, table: string, writable: boolean): string | null {
  const parts: string[] = []
  if (table === 'student_grade_items') {
    const byCode = new Map<string, Set<string>>()
    for (const o of scope.offerings.values()) {
      if ((writable && !o.writable) || !o.code || !o.students.size) continue
      const set = byCode.get(o.code) || new Set<string>()
      o.students.forEach((x) => set.add(x))
      byCode.set(o.code, set)
    }
    for (const [code, students] of byCode) parts.push(`and(course_code.eq.${pgValue(code)},student_id.in.(${[...students].join(',')}))`)
  } else {
    for (const [id, o] of scope.offerings) {
      if ((writable && !o.writable) || !o.students.size) continue
      parts.push(`and(offering_id.eq.${id},student_id.in.(${[...o.students].join(',')}))`)
    }
  }
  return parts.length ? `(${parts.join(',')})` : null
}

// May this teacher write this (offering or course, student) pair?
function canWrite(scope: TeacherScope, table: string, row: Row): boolean {
  const student = row.student_id
  if (typeof student !== 'string') return false
  if (table === 'student_grade_items') {
    for (const o of scope.offerings.values()) if (o.writable && o.code && o.code === row.course_code && o.students.has(student)) return true
    return false
  }
  const o = typeof row.offering_id === 'string' ? scope.offerings.get(row.offering_id) : undefined
  return !!o && o.writable && o.students.has(student)
}

function parseBody(body: ArrayBuffer | undefined): Row[] | null {
  if (!body || !body.byteLength) return []
  try {
    const v = JSON.parse(new TextDecoder().decode(body))
    const list = Array.isArray(v) ? v : [v]
    return list.every((r) => r && typeof r === 'object' && !Array.isArray(r)) ? list as Row[] : null
  } catch (_e) {
    return null
  }
}

// Decide whether a non-admin may run this request, and with which extra filters.
// `lookup` replays a read with the service role (used to check the rows a PATCH would change). null = the database could not be asked.
export async function gradeAccess(
  table: string,
  role: GradeRole,
  subject: string,
  method: string,
  params: URLSearchParams,
  prefer: string,
  body: ArrayBuffer | undefined,
  deps: GradeDeps,
  now: number,
): Promise<Decision | null> {
  const read = READ.has(method)
  // Embedded resources (select=*,students(*), …) could reach other tables or other courses' grades through a relationship
  for (const v of params.getAll('select')) if (/[()]/.test(v)) return refuse('Embedded selects are not available for this account')

  if (role === 'viewer') {
    if (!read || table === 'grade_audit_log') return refuse('This account is read-only')
    return { ok: true, filters: [] }
  }

  if (role === 'student') {
    if (!read || table === 'grade_audit_log') return refuse(table === 'attendance_records' ? 'Students can only read their own attendance' : 'Students can only read their own grades')
    const me = await studentOf(deps, subject, now)
    if (me === null) return null
    if (me === 'none') return { ok: true, filters: [], empty: true }
    return { ok: true, filters: [['student_id', `eq.${table === 'transfer_credits' ? me.code : me.id}`]] }
  }

  // teacher
  if (table === 'transfer_credits') return refuse('Transfer credit is managed by the Registrar')
  if (table === 'grade_audit_log' && !read) return refuse('The audit log cannot be changed')
  const scope = await teacherScope(deps, subject, now)
  if (scope === null) return null
  if (scope === 'inactive') return refuse('This teacher account is not active', 401, 'unauthorized')
  const actor = { role: 'teacher', id: scope.teacher.id, name: scope.teacher.name, email: scope.teacher.email }

  if (read) {
    const f = teacherFilter(scope, table, false)
    return f ? { ok: true, filters: [['or', f]] } : { ok: true, filters: [], empty: true }
  }
  const filter = teacherFilter(scope, table, true)
  const attendance = table === 'attendance_records'
  if (!filter) return refuse(attendance ? 'You have no course offerings open for attendance' : 'You have no course offerings open for grading')
  const key = table === 'student_grade_items' ? 'course_code' : 'offering_id'
  const outOfScope = attendance
    ? 'You can only record attendance for the students of your own course offerings (open semesters only)'
    : 'You can only grade the students of your own course offerings (open semesters only)'

  const list = parseBody(body)
  if (list === null) return refuse('Invalid request body', 400, 'bad_request')
  if (list.length > MAX_ROWS) return refuse('Too many rows in one request', 400, 'bad_request')

  if (method === 'POST' || method === 'PUT') {
    if (method === 'PUT') return refuse('Not allowed')
    if (!list.length) return refuse('Nothing to save', 400, 'bad_request')
    for (const r of list) {
      if ('id' in r) return refuse('Rows are identified by the server')
      if (!canWrite(scope, table, r)) return refuse(outOfScope)
    }
    // An upsert must resolve on a key that contains the offering (or course) and the student, so it cannot reach another row
    const onConflict = params.get('on_conflict') ?? ''
    const merging = /resolution=(merge|ignore)-duplicates/.test(prefer)
    if (onConflict || merging) {
      const cols = onConflict.split(',').map((s) => s.trim())
      if (!cols.includes(key) || !cols.includes('student_id')) return refuse('Not allowed')
    }
    return { ok: true, filters: [], actor }
  }

  if (method === 'PATCH') {
    if (list.length !== 1) return refuse('Invalid request body', 400, 'bad_request')
    const patch = list[0]
    if ('id' in patch) return refuse('Rows are identified by the server')
    // Moving a grade to another offering or student: the result must still be in this teacher's scope
    if (key in patch || 'student_id' in patch) {
      const q = new URLSearchParams(params)
      q.delete('select'); q.delete('columns')
      q.set('select', `${key},student_id`)
      q.append('or', filter)
      const targets = await rows(deps, `${table}?${q.toString()}`)
      if (targets === null) return null
      for (const t of targets) {
        const target = { [key]: key in patch ? patch[key] : t[key], student_id: 'student_id' in patch ? patch.student_id : t.student_id }
        if (!canWrite(scope, table, target)) return refuse(outOfScope)
      }
    }
    return { ok: true, filters: [['or', filter]], actor }
  }

  if (method === 'DELETE') return { ok: true, filters: [['or', filter]], actor }
  return refuse('Not allowed')
}

// The identity recorded in grade_audit_log (read by the trigger from the x-acnhs-actor request header)
export function actorHeader(actor: Row): string {
  const bytes = new TextEncoder().encode(JSON.stringify(actor))
  let bin = ''
  bytes.forEach((b) => { bin += String.fromCharCode(b) })
  return btoa(bin)
}
