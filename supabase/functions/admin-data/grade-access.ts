// Role-based access to grade data through the admin-data gateway (see GRADES-RBAC-SETUP.md).
//
//   admin    everything (requests are replayed unchanged)
//   teacher  student_grades, student_grade_items: only rows of the courses they are the instructor of (courses.teacher_id), and only
//            for students enrolled in that course (a student group enrolled in course_enrollments). They may read, enter, change and
//            remove those grades. grade_audit_log: read, same scope. transfer_credits: never.
//   student  read their own student_grades, student_grade_items and transfer_credits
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

export const GRADE_TABLES = new Set(['student_grades', 'student_grade_items', 'transfer_credits', 'grade_audit_log'])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const READ = new Set(['GET', 'HEAD'])
const MAX_ROWS = 500
const CACHE_MS = 20_000

type Row = Record<string, unknown>

export interface TeacherScope {
  teacher: { id: string; name: string; email: string }
  courses: Map<string, Set<string>>   // course code -> ids (students.id) of the students enrolled in it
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

// The courses a teacher is the instructor of, and who is enrolled in each. null = the database could not be asked.
export async function teacherScope(deps: GradeDeps, teacherId: string, now: number): Promise<TeacherScope | 'inactive' | null> {
  const hit = teacherCache.get(teacherId)
  if (hit && now - hit.at < CACHE_MS) return hit.scope
  const t = await rows(deps, `teachers?select=id,full_name,email,active&id=eq.${encodeURIComponent(teacherId)}&limit=1`)
  if (t === null) return null
  if (t.length !== 1 || t[0].active !== true) {
    teacherCache.set(teacherId, { at: now, scope: 'inactive' })
    return 'inactive'
  }
  const courses = await rows(deps, `courses?select=code,semester&teacher_id=eq.${encodeURIComponent(teacherId)}`)
  if (courses === null) return null
  const scope: TeacherScope = { teacher: { id: teacherId, name: String(t[0].full_name || ''), email: String(t[0].email || '') }, courses: new Map() }
  const codes = [...new Set(courses.map((c) => String(c.code || '')).filter(Boolean))]
  codes.forEach((c) => scope.courses.set(c, new Set()))
  if (codes.length) {
    const enr = await rows(deps, `course_enrollments?select=course_code,semester,enrolled_group_ids&course_code=in.${encodeURIComponent(inList(codes))}`)
    if (enr === null) return null
    // An enrollment counts only for the course row (code + semester) this teacher teaches
    const taught = new Set(courses.map((c) => `${c.code}\u0000${c.semester}`))
    const groupsByCourse = new Map<string, Set<string>>()
    for (const e of enr) {
      if (!taught.has(`${e.course_code}\u0000${e.semester}`)) continue
      const set = groupsByCourse.get(String(e.course_code)) || new Set<string>()
      for (const g of Array.isArray(e.enrolled_group_ids) ? e.enrolled_group_ids : []) set.add(String(g))
      groupsByCourse.set(String(e.course_code), set)
    }
    const allGroups = new Set([...groupsByCourse.values()].flatMap((s) => [...s]))
    if (allGroups.size) {
      const groups = await rows(deps, `student_groups?select=id,student_ids&id=in.${encodeURIComponent(inList(allGroups))}`)
      if (groups === null) return null
      const members = new Map(groups.map((g) => [String(g.id), (Array.isArray(g.student_ids) ? g.student_ids : []).map(String).filter((s) => UUID_RE.test(s))]))
      for (const [code, gids] of groupsByCourse) {
        const set = scope.courses.get(code)!
        for (const gid of gids) for (const sid of members.get(gid) || []) set.add(sid)
      }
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

// The rows a teacher may touch: (course, enrolled student) pairs, as one PostgREST logic tree
function teacherFilter(scope: TeacherScope): string | null {
  const parts: string[] = []
  for (const [code, students] of scope.courses) {
    if (students.size) parts.push(`and(course_code.eq.${pgValue(code)},student_id.in.(${[...students].join(',')}))`)
  }
  return parts.length ? `(${parts.join(',')})` : null
}

const inScope = (scope: TeacherScope, code: unknown, student: unknown): boolean =>
  typeof code === 'string' && typeof student === 'string' && !!scope.courses.get(code)?.has(student)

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
    if (!read || table === 'grade_audit_log') return refuse('Students can only read their own grades')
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
  const filter = teacherFilter(scope)

  if (read) return filter ? { ok: true, filters: [['or', filter]] } : { ok: true, filters: [], empty: true }
  if (!filter) return refuse('You have no enrolled students in your assigned courses')

  const list = parseBody(body)
  if (list === null) return refuse('Invalid request body', 400, 'bad_request')
  if (list.length > MAX_ROWS) return refuse('Too many rows in one request', 400, 'bad_request')

  if (method === 'POST' || method === 'PUT') {
    if (method === 'PUT') return refuse('Not allowed')
    if (!list.length) return refuse('Nothing to save', 400, 'bad_request')
    for (const r of list) {
      if ('id' in r) return refuse('Grade rows are identified by the server')
      if (!inScope(scope, r.course_code, r.student_id)) return refuse('You can only grade students enrolled in your own courses')
    }
    // An upsert must resolve on a key that contains the course and the student, so it cannot reach another course's row
    const onConflict = params.get('on_conflict') ?? ''
    const merging = /resolution=(merge|ignore)-duplicates/.test(prefer)
    if (onConflict || merging) {
      const cols = onConflict.split(',').map((s) => s.trim())
      if (!cols.includes('course_code') || !cols.includes('student_id')) return refuse('Not allowed')
    }
    return { ok: true, filters: [], actor }
  }

  if (method === 'PATCH') {
    if (list.length !== 1) return refuse('Invalid request body', 400, 'bad_request')
    const patch = list[0]
    if ('id' in patch) return refuse('Grade rows are identified by the server')
    // Moving a grade to another course or student: the result must still be in this teacher's scope
    if ('course_code' in patch || 'student_id' in patch) {
      const q = new URLSearchParams(params)
      q.delete('select'); q.delete('columns')
      q.set('select', 'course_code,student_id')
      q.append('or', filter)
      const targets = await rows(deps, `${table}?${q.toString()}`)
      if (targets === null) return null
      for (const t of targets) {
        const code = 'course_code' in patch ? patch.course_code : t.course_code
        const student = 'student_id' in patch ? patch.student_id : t.student_id
        if (!inScope(scope, code, student)) return refuse('You can only grade students enrolled in your own courses')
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
