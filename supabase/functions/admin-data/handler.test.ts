// deno test supabase/functions/admin-data/handler.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { signAdminToken } from '../_shared/admin-token.ts'
import { signPortalToken } from '../_shared/send-policy.ts'
import { handleAdminData } from './handler.ts'
import { clearGradeCaches } from './grade-access.ts'
import { clearStorageCache } from './storage-access.ts'
import { clearAppCache } from './app-access.ts'
import { FINANCE_OWNER_ID as OWNER, FINANCE_TABLES } from './owner-access.ts'

const SECRET = 'test-secret-test-secret-test-secret-0123456789'
const BASE = 'https://db.example'
const T1 = '11111111-1111-4111-8111-111111111111'   // teaches ENG 101 to group g1 in Fall 2026, and ENG 101 in closed Spring 2026
const T2 = '22222222-2222-4222-8222-222222222222'   // teaches NUR101 in Fall 2026
const T3 = '33333333-3333-4333-8333-333333333333'   // no courses
const T4 = '44444444-4444-4444-8444-444444444444'   // inactive
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'   // on the rosters of O1 (ENG 101), O2 (NUR101), O3 (closed)
const S2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'   // on O1
const S3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'   // on O9 only (another instructor's ENG 101 group)
const O1 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'   // ENG 101 · Fall 2026 · T1
const O2 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2'   // NUR101 · Fall 2026 · T2
const O3 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd3'   // ENG 101 · Spring 2026 (closed) · T1
const O9 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd9'   // ENG 101 · Fall 2026 · another group · T2
const FA26 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'
const SP26 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2'
const APP1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'  // S1's application (student portal token subject)
const ADMIN = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'

interface Call { method: string; url: URL; headers: Headers; body: string }
let calls: Call[] = []
let lookupRows: (path: string, q: URLSearchParams) => unknown[] | undefined = () => undefined

function db(path: string, q: URLSearchParams): unknown[] | undefined {
  const custom = lookupRows(path, q)
  if (custom) return custom
  const id = (q.get('id') || '').replace(/^eq\./, '')
  if (path === 'admin_users') return id === ADMIN || id === OWNER ? [{ id }] : []
  if (path === 'teachers') {
    const all: Record<string, unknown> = {
      [T1]: { id: T1, full_name: 'Արմեն Teacher', email: 't1@acnhs.am', active: true },
      [T2]: { id: T2, full_name: 'T Two', email: 't2@acnhs.am', active: true },
      [T3]: { id: T3, full_name: 'T Three', email: 't3@acnhs.am', active: true },
      [T4]: { id: T4, full_name: 'T Four', email: 't4@acnhs.am', active: false },
    }
    return all[id] ? [all[id]] : []
  }
  if (path === 'course_offerings') {
    const t = (q.get('instructor_id') || '').replace(/^eq\./, '')
    return [
      { id: O1, status: 'active', semester_id: FA26, instructor_id: T1 },
      { id: O3, status: 'completed', semester_id: SP26, instructor_id: T1 },
      { id: O2, status: 'active', semester_id: FA26, instructor_id: T2 },
      { id: O9, status: 'active', semester_id: FA26, instructor_id: T2 },
    ].filter((o) => o.instructor_id === t)
  }
  if (path === 'course_offering_roster') {
    const ids = (q.get('offering_id') || '').replace(/^in\.\(|\)$/g, '').split(',')
    return [
      { offering_id: O1, course_code: 'ENG 101', student_id: S1 },
      { offering_id: O1, course_code: 'ENG 101', student_id: S2 },
      { offering_id: O2, course_code: 'NUR101', student_id: S1 },
      { offering_id: O3, course_code: 'ENG 101', student_id: S1 },
      { offering_id: O9, course_code: 'ENG 101', student_id: S3 },
    ].filter((r) => ids.includes(r.offering_id))
  }
  if (path === 'academic_semesters') return [{ id: FA26, status: 'active' }, { id: SP26, status: 'closed' }]
  if (path === 'students') return (q.get('application_id') || '') === `eq.${APP1}` ? [{ id: S1, student_id: 'ACNHS-1000001' }] : []
  return undefined
}

const fetchFn: typeof fetch = async (input, init) => {
  const url = new URL(String(input))
  const path = url.pathname.replace('/rest/v1/', '')
  const method = (init?.method || 'GET').toUpperCase()
  const headers = new Headers(init?.headers)
  const body = init?.body ? new TextDecoder().decode(init.body as ArrayBuffer) : ''
  // Lookups made by the gateway itself only select a few columns; replays carry the page's request
  const lookup = method === 'GET' && !headers.has('accept') && db(path, url.searchParams) !== undefined && !url.searchParams.has('x-replay')
  if (lookup) return new Response(JSON.stringify(db(path, url.searchParams)), { status: 200 })
  calls.push({ method, url, headers, body })
  return new Response(JSON.stringify([{ replayed: true }]), { status: 200, headers: { 'content-type': 'application/json' } })
}

const deps = { env: (n: string) => ({ ADMIN_TOKEN_SECRET: SECRET, SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: 'service' } as Record<string, string>)[n], fetchFn, now: () => Date.now() }

async function send(table: string, opts: { method?: string; query?: string; body?: unknown; teacher?: string; student?: string; viewer?: string; admin?: boolean | { id: string; email?: string; role?: string }; headers?: Record<string, string> } = {}) {
  const headers = new Headers({ origin: 'https://www.acnhs.am', accept: 'application/json', ...(opts.headers || {}) })
  if (opts.admin) headers.set('x-admin-token', await signAdminToken(SECRET, { id: ADMIN, email: 'admin@acnhs.am', role: 'admin', ...(typeof opts.admin === 'object' ? opts.admin : {}) }))
  if (opts.teacher) headers.set('x-portal-token', await signPortalToken(SECRET, { id: opts.teacher, role: 'teacher' }))
  if (opts.student) headers.set('x-portal-token', await signPortalToken(SECRET, { id: opts.student, role: 'student' }))
  if (opts.viewer) headers.set('x-portal-token', await signPortalToken(SECRET, { id: opts.viewer, role: 'viewer' }))
  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body)
  if (body) headers.set('content-type', 'application/json')
  calls = []
  const res = await handleAdminData(new Request(`https://fn.example/functions/v1/admin-data/${table}${opts.query ? '?' + opts.query : ''}`, { method: opts.method || 'GET', headers, body }), deps)
  return { res, json: await res.json().catch(() => null), upstream: calls }
}

const scope = (u: URL) => u.searchParams.getAll('or')
const actorOf = (h: Headers) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(h.get('x-acnhs-actor')!), (c) => c.charCodeAt(0))))

Deno.test('teacher reads only their course + enrolled students, own filters kept', async () => {
  clearGradeCaches(); lookupRows = () => undefined
  const { res, upstream } = await send('student_grades', { teacher: T1, query: 'select=*&student_id=eq.' + S1 })
  assertEquals(res.status, 200)
  assertEquals(upstream.length, 1)
  assertEquals(upstream[0].url.searchParams.get('student_id'), `eq.${S1}`)
  // closed semesters stay readable
  assertEquals(scope(upstream[0].url), [`(and(offering_id.eq.${O1},student_id.in.(${S1},${S2})),and(offering_id.eq.${O3},student_id.in.(${S1})))`])
})

Deno.test('teacher cannot widen the scope with their own or=, nor embed other tables', async () => {
  clearGradeCaches()
  const a = await send('student_grades', { teacher: T1, query: 'or=(course_code.eq.NUR101,course_code.eq.ENG%20101)' })
  assertEquals(scope(a.upstream[0].url).length, 2)   // both trees must hold (PostgREST ANDs them)
  const b = await send('student_grades', { teacher: T1, query: 'select=*,students(student_grades(*))' })
  assertEquals(b.res.status, 403)
  assertEquals(b.upstream.length, 0)
})

Deno.test('teacher may grade an enrolled student of their course; actor recorded', async () => {
  clearGradeCaches()
  const { res, upstream } = await send('student_grades', { teacher: T1, method: 'POST', body: { student_id: S2, offering_id: O1, grade: 'A', letter_grade: 'A', grade_points: 4 }, headers: { 'x-acnhs-actor': btoa('{"role":"admin"}') } })
  assertEquals(res.status, 200)
  const actor = actorOf(upstream[0].headers)
  assertEquals(actor.role, 'teacher')
  assertEquals(actor.id, T1)
  assertEquals(actor.name, 'Արմեն Teacher')   // UTF-8 survives the header
})

Deno.test('teacher cannot grade other offerings, students off the roster, closed semesters, or pick the row id', async () => {
  clearGradeCaches()
  for (const body of [
    { student_id: S1, offering_id: O2, grade: 'A' },                 // another instructor's offering
    { student_id: S3, offering_id: O1, grade: 'A' },                 // not on this offering's roster (in another group)
    { student_id: S3, offering_id: O9, grade: 'A' },                 // same course code, another instructor's group
    { student_id: S1, offering_id: O3, grade: 'A' },                 // own offering, but the semester is closed
    { student_id: S1, course_code: 'ENG 101', grade: 'A' },          // no offering at all
    { id: '99999999-9999-4999-8999-999999999999', student_id: S1, offering_id: O1, grade: 'A' },
    [{ student_id: S1, offering_id: O1 }, { student_id: S1, offering_id: O2 }],
  ]) {
    const r = await send('student_grades', { teacher: T1, method: 'POST', body })
    assertEquals(r.res.status, 403, JSON.stringify(body))
    assertEquals(r.upstream.length, 0)
  }
})

Deno.test('teacher upsert of grade items must resolve on the course + student key', async () => {
  clearGradeCaches()
  const ok = await send('student_grade_items', { teacher: T1, method: 'POST', query: 'on_conflict=student_id,course_code,grade_item_id', headers: { prefer: 'resolution=merge-duplicates' }, body: [{ student_id: S1, course_code: 'ENG 101', grade_item_id: 'quiz', score: 90 }] })
  assertEquals(ok.res.status, 200)
  const bad = await send('student_grade_items', { teacher: T1, method: 'POST', query: 'on_conflict=id', headers: { prefer: 'resolution=merge-duplicates' }, body: [{ student_id: S1, course_code: 'ENG 101', grade_item_id: 'quiz', score: 90 }] })
  assertEquals(bad.res.status, 403)
  const other = await send('student_grade_items', { teacher: T1, method: 'POST', query: 'on_conflict=student_id,course_code,grade_item_id', body: [{ student_id: S3, course_code: 'ENG 101', grade_item_id: 'quiz', score: 90 }] })
  assertEquals(other.res.status, 403)
  const items = await send('student_grade_items', { teacher: T1 })
  assertEquals(scope(items.upstream[0].url), [`(and(course_code.eq."ENG 101",student_id.in.(${S1},${S2})))`])
})

Deno.test('teacher update/delete is limited to their scope; moving a grade out is refused', async () => {
  clearGradeCaches()
  const up = await send('student_grades', { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { letter_grade: 'B', grade: 'B', grade_points: 3 } })
  assertEquals(up.res.status, 200)
  // changes reach only the open offering, never the closed semester's
  assertEquals(scope(up.upstream[0].url), [`(and(offering_id.eq.${O1},student_id.in.(${S1},${S2})))`])
  lookupRows = (path, q) => (path === 'student_grades' && q.get('select') === 'offering_id,student_id' ? [{ offering_id: O1, student_id: S1 }] : undefined)
  const move = await send('student_grades', { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { offering_id: O2, grade: 'A' } })
  assertEquals(move.res.status, 403)
  const keep = await send('student_grades', { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { offering_id: O1, student_id: S1, grade: 'A' } })
  assertEquals(keep.res.status, 200)
  lookupRows = () => undefined
  const del = await send('student_grades', { teacher: T1, method: 'DELETE', query: 'id=eq.x' })
  assertEquals(del.res.status, 200)
  assertEquals(scope(del.upstream[0].url).length, 1)
})

Deno.test('teacher: no transfer credit, read-only audit log in scope, nothing without courses, inactive refused', async () => {
  clearGradeCaches()
  assertEquals((await send('transfer_credits', { teacher: T1 })).res.status, 403)
  const audit = await send('grade_audit_log', { teacher: T1, query: 'order=changed_at.desc' })
  assertEquals(audit.res.status, 200)
  assertEquals(scope(audit.upstream[0].url).length, 1)
  assertEquals((await send('grade_audit_log', { teacher: T1, method: 'POST', body: { action: 'delete' } })).res.status, 403)
  const none = await send('student_grades', { teacher: T3 })
  assertEquals(none.json, [])
  assertEquals(none.upstream.length, 0)
  assertEquals((await send('student_grades', { teacher: T3, method: 'POST', body: { student_id: S1, offering_id: O1 } })).res.status, 403)
  assertEquals((await send('student_grades', { teacher: T4 })).res.status, 401)
})

Deno.test('an instructor with several offerings manages each with its own roster', async () => {
  clearGradeCaches()
  const r = await send('student_grades', { teacher: T2 })
  assertEquals(scope(r.upstream[0].url), [`(and(offering_id.eq.${O2},student_id.in.(${S1})),and(offering_id.eq.${O9},student_id.in.(${S3})))`])
  assertEquals((await send('student_grades', { teacher: T2, method: 'POST', body: { student_id: S3, offering_id: O9 } })).res.status, 200)
  assertEquals((await send('student_grades', { teacher: T2, method: 'POST', body: { student_id: S3, offering_id: O2 } })).res.status, 403)
  assertEquals((await send('student_grades', { teacher: T2, method: 'POST', body: { student_id: S1, offering_id: O9 } })).res.status, 403)
})

Deno.test('students read only their own grades and transfers; viewer is read-only', async () => {
  clearGradeCaches()
  const g = await send('student_grades', { student: APP1 })
  assertEquals(g.upstream[0].url.searchParams.get('student_id'), `eq.${S1}`)
  const t = await send('transfer_credits', { student: APP1, query: 'status=eq.approved' })
  assertEquals(t.upstream[0].url.searchParams.getAll('student_id'), ['eq.ACNHS-1000001'])
  assertEquals((await send('student_grades', { student: APP1, method: 'PATCH', query: 'id=eq.x', body: { grade: 'A' } })).res.status, 403)
  assertEquals((await send('grade_audit_log', { student: APP1 })).res.status, 403)
  assertEquals((await send('student_grades', { viewer: APP1 })).res.status, 200)
  assertEquals((await send('student_grades', { viewer: APP1, method: 'DELETE', query: 'id=eq.x' })).res.status, 403)
})

Deno.test('admins keep full access; their grade writes are attributed', async () => {
  clearGradeCaches()
  const r = await send('student_grades', { admin: true, query: 'select=*' })
  assertEquals(r.res.status, 200)
  assertEquals(scope(r.upstream[0].url), [])
  const w = await send('student_grades', { admin: true, method: 'POST', body: { student_id: S3, course_code: 'ANY', grade: 'A' } })
  assertEquals(w.res.status, 200)
  assertEquals(actorOf(w.upstream[0].headers), { role: 'admin', id: ADMIN, email: 'admin@acnhs.am' })
  assertEquals((await send('transfer_credits', { admin: true })).res.status, 200)
})

Deno.test('course / enrollment / group / teacher changes are admin-only', async () => {
  clearGradeCaches()
  for (const table of ['courses', 'course_enrollments', 'student_groups', 'teachers', 'academic_semesters', 'course_offerings', 'teacher_group_assignments', 'certificates']) {
    assertEquals((await send(table, { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { teacher_id: T1 } })).res.status, 401, table)
    assertEquals((await send(table, { method: 'POST', body: {} })).res.status, 401, table)
    assertEquals((await send(table, { admin: true, method: 'PATCH', query: 'id=eq.x', body: { name: 'x' } })).res.status, 200, table)
    assertEquals((await send(table, { admin: true })).res.status, 403, table)   // reads are not routed through the gateway
  }
  assertEquals((await send('student_grades')).res.status, 401)
  assertEquals((await send('email_history', { teacher: T1 })).res.status, 401)
})

Deno.test('attendance: instructor records own offerings only, closed read-only; students read their own', async () => {
  clearGradeCaches(); lookupRows = () => undefined
  const read = await send('attendance_records', { teacher: T1, query: 'select=*&offering_id=eq.' + O1 })
  assertEquals(scope(read.upstream[0].url), [`(and(offering_id.eq.${O1},student_id.in.(${S1},${S2})),and(offering_id.eq.${O3},student_id.in.(${S1})))`])
  const key = 'on_conflict=offering_id,student_id,session_date,session_type'
  const row = (student: string, offering: string) => [{ offering_id: offering, student_id: student, session_date: '2026-12-01', session_type: 'lecture', status: 'present' }]
  const ok = await send('attendance_records', { teacher: T1, method: 'POST', query: key, headers: { prefer: 'resolution=merge-duplicates' }, body: row(S2, O1) })
  assertEquals(ok.res.status, 200)
  assertEquals(actorOf(ok.upstream[0].headers).role, 'teacher')
  for (const [student, offering] of [[S1, O2], [S3, O1], [S1, O3]]) {
    const r = await send('attendance_records', { teacher: T1, method: 'POST', query: key, body: row(student, offering) })
    assertEquals(r.res.status, 403, `${student} ${offering}`)
    assertEquals(r.upstream.length, 0)
  }
  assertEquals((await send('attendance_records', { teacher: T1, method: 'POST', query: 'on_conflict=student_id,course_code,session_date,session_type', headers: { prefer: 'resolution=merge-duplicates' }, body: row(S2, O1) })).res.status, 403)
  const del = await send('attendance_records', { teacher: T1, method: 'DELETE', query: `offering_id=eq.${O1}&session_date=eq.2026-12-01` })
  assertEquals(scope(del.upstream[0].url), [`(and(offering_id.eq.${O1},student_id.in.(${S1},${S2})))`])
  const mine = await send('attendance_records', { student: APP1 })
  assertEquals(mine.upstream[0].url.searchParams.get('student_id'), `eq.${S1}`)
  assertEquals((await send('attendance_records', { student: APP1, method: 'POST', body: row(S1, O1) })).res.status, 403)
  assertEquals((await send('attendance_records')).res.status, 401)
})

Deno.test('applications/students: own record for students, rosters for teachers, read-only viewer, nothing without a session', async () => {
  clearGradeCaches(); lookupRows = () => undefined
  const own = await send('applications', { student: APP1, query: 'select=*&username=eq.someone' })
  assertEquals(own.res.status, 200)
  assertEquals(own.upstream[0].url.searchParams.getAll('id'), [`eq.${APP1}`])
  const rec = await send('students', { student: APP1, query: 'select=id&student_id=eq.ACNHS-1' })
  assertEquals(rec.upstream[0].url.searchParams.getAll('application_id'), [`eq.${APP1}`])
  const edit = await send('applications', { student: APP1, method: 'PATCH', query: 'id=eq.x', body: { uploaded_documents: [] } })
  assertEquals(edit.res.status, 200)
  assertEquals(edit.upstream[0].url.searchParams.getAll('id'), ['eq.x', `eq.${APP1}`])
  for (const body of [{ status: 'ENROLLED' }, { institutional_email: 'registrar@acnhs.am' }, { username: 'hrach' }, { uploaded_documents: [], email: 'x@y.z' }]) {
    const r = await send('applications', { student: APP1, method: 'PATCH', query: 'id=eq.x', body })
    assertEquals(r.res.status, 403, JSON.stringify(body))
    assertEquals(r.upstream.length, 0)
  }
  assertEquals((await send('applications', { student: APP1, method: 'DELETE', query: 'id=eq.x' })).res.status, 403)
  assertEquals((await send('students', { student: APP1, method: 'POST', body: { full_name: 'x' } })).res.status, 403)
  assertEquals((await send('applications', { student: APP1, query: 'select=*,students(*)' })).res.status, 403)
  const t = await send('students', { teacher: T1, query: 'select=id,full_name' })
  assertEquals(t.upstream[0].url.searchParams.getAll('id'), [`in.(${S1},${S2})`])
  assertEquals((await send('applications', { teacher: T1 })).json, [])
  assertEquals((await send('students', { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { full_name: 'x' } })).res.status, 403)
  assertEquals((await send('applications', { viewer: APP1 })).res.status, 200)
  assertEquals((await send('applications', { viewer: APP1, method: 'PATCH', query: 'id=eq.x', body: { payload: {} } })).res.status, 403)
  assertEquals((await send('applications')).res.status, 401)
  const adm = await send('applications', { admin: true, method: 'DELETE', query: 'id=eq.x' })
  assertEquals(adm.res.status, 200)
  assertEquals(scope(adm.upstream[0].url), [])
})

Deno.test('teacher scope is not taken from a forged token', async () => {
  clearGradeCaches()
  const forged = (await signPortalToken('another-secret-another-secret-another-secret', { id: T1, role: 'teacher' }))
  const r = await send('student_grades', { headers: { 'x-portal-token': forged } })
  assertEquals(r.res.status, 401)
  assert(r.upstream.length === 0)
})

Deno.test('activity log: only signed-in people add lines, written in their own name; reads stay admin-only', async () => {
  clearGradeCaches(); lookupRows = () => undefined
  const line = { action_type: 'update', action_category: 'user', action_description: '<img src=x onerror=alert(1)>', user_email: 'hrachfilm@gmail.com', user_name: 'Boss', target_name: 'x'.repeat(500), status: 'ignored' }
  assertEquals((await send('user_activity_log', { method: 'POST', body: line })).res.status, 401)
  const s = await send('user_activity_log', { student: APP1, method: 'POST', body: [line] })
  assertEquals(s.res.status, 201)
  const w = s.upstream.find((c) => c.method === 'POST')!
  const row = JSON.parse(w.body)[0]
  assertEquals(row.user_email, `student:${APP1}`)
  assertEquals(row.target_name.length, 200)
  assertEquals(row.status, undefined)
  assertEquals(row.metadata.actor, { role: 'student', id: APP1 })
  assertEquals(w.url.search, '')
  const a = await send('user_activity_log', { admin: true, method: 'POST', body: { ...line, user_email: 'someone@else.am' } })
  const arow = JSON.parse(a.upstream.find((c) => c.method === 'POST')!.body)[0]
  assertEquals([arow.user_email, arow.user_id], ['admin@acnhs.am', ADMIN])
  assertEquals((await send('user_activity_log', { admin: true, method: 'POST', body: { action_type: 'x' } })).res.status, 400)
  assertEquals((await send('user_activity_log', { student: APP1, method: 'PATCH', query: 'id=eq.x', body: { action_type: 'x' } })).res.status, 403)
  assertEquals((await send('user_activity_log', { student: APP1 })).res.status, 401)
})

Deno.test('applicant session: own application only, no mail, no grades; questionnaires and forms stay with their owner', async () => {
  clearGradeCaches()
  let invited: string | null = '2026-02-08T10:00:00Z'
  lookupRows = (path, q) => {
    if (path === 'applications' && q.get('select') === 'control_number,document_id,questionnaire_invited_at') return [{ control_number: 'ACN-2026-1', document_id: 'D1', questionnaire_invited_at: invited }]
    if (path === 'students' && q.get('select') === 'id,student_id') return [{ id: S1, student_id: 'ACNHS-1000001' }]
    return undefined
  }
  const applicant = async (table: string, o: { method?: string; query?: string; body?: unknown } = {}) =>
    send(table, { ...o, headers: { 'x-portal-token': await signPortalToken(SECRET, { id: APP1, role: 'applicant' }) } })
  const own = await applicant('applications', { query: 'select=*&control_number=eq.ACN-2026-1' })
  assertEquals(own.upstream[0].url.searchParams.getAll('id'), [`eq.${APP1}`])
  assertEquals((await applicant('applications', { method: 'PATCH', query: 'id=eq.x', body: { status: 'ENROLLED' } })).res.status, 403)
  assertEquals((await applicant('email_history')).res.status, 401)
  assertEquals((await applicant('student_grades')).res.status, 401)
  // questionnaire: own application id and control number only
  const q = await applicant('enrollment_questionnaires', { query: 'select=questionnaire_data&control_number=eq.ACN-2026-9' })
  assertEquals(q.upstream[0].url.searchParams.getAll('application_id'), [`eq.${APP1}`])
  const ok = await applicant('enrollment_questionnaires', { method: 'POST', query: 'on_conflict=control_number', body: { application_id: APP1, control_number: 'ACN-2026-1', questionnaire_data: {} } })
  assertEquals(ok.res.status, 200)
  assertEquals((await applicant('enrollment_questionnaires', { method: 'POST', query: 'on_conflict=control_number', body: { application_id: APP1, control_number: 'ACN-2026-9', questionnaire_data: {} } })).res.status, 403)
  assertEquals((await applicant('enrollment_questionnaires', { method: 'POST', body: { application_id: S2, questionnaire_data: {} } })).res.status, 403)
  assertEquals((await applicant('enrollment_questionnaires', { method: 'DELETE', query: 'id=eq.x' })).res.status, 403)
  invited = null
  const early = await applicant('enrollment_questionnaires', { method: 'POST', body: { application_id: APP1, control_number: 'ACN-2026-1', questionnaire_data: {} } })
  assertEquals([early.res.status, early.json.code], [403, 'not_invited'])
  assertEquals((await applicant('enrollment_questionnaires')).res.status, 200)
  assertEquals((await applicant('student_form_submissions')).json, [])
  // student forms: own ids only, office fields refused
  const f = await send('student_form_submissions', { student: APP1, query: 'select=id&or=(student_id.eq.X,institutional_email.eq.y)' })
  assertEquals(f.upstream[0].url.searchParams.getAll('student_id'), [`in.(${APP1},${S1},ACNHS-1000001)`])
  assertEquals((await send('student_form_submissions', { student: APP1, method: 'POST', body: [{ student_id: 'ACNHS-1000001', form_key: 'x', status: 'submitted' }] })).res.status, 200)
  assertEquals((await send('student_form_submissions', { student: APP1, method: 'POST', body: [{ student_id: 'ACNHS-9', form_key: 'x' }] })).res.status, 403)
  assertEquals((await send('student_form_submissions', { student: APP1, method: 'POST', body: [{ student_id: 'ACNHS-1000001', status: 'approved' }] })).res.status, 403)
  assertEquals((await send('student_form_submissions', { student: APP1, method: 'PATCH', query: 'id=eq.1', body: { status: 'approved' } })).res.status, 403)
  assertEquals((await send('student_form_submissions', { student: APP1, method: 'PATCH', query: 'id=eq.1', body: { attachments: [] } })).res.status, 200)
  assertEquals((await send('enrollment_questionnaires')).res.status, 401)
  lookupRows = () => undefined
})

Deno.test('private documents: signed links for admins and for a student\'s own files only; removal is admin-only', async () => {
  clearGradeCaches(); clearStorageCache()
  const mine = 'applications/REF-1/1700000000000_passport.pdf'
  lookupRows = (path) => {
    if (path === 'applications') return [{ uploaded_documents: [{ url: `${BASE}/storage/v1/object/public/application-documents/${mine}` }], payload: {} }]
    if (path === 'students') return [{ id: S1, student_id: 'ACNHS-1000001', metadata: {} }]
    if (path === 'student_form_submissions' || path === 'email_history') return []
    return undefined
  }
  const signOne = (p: string, who: Record<string, unknown>) => send(`__storage/object/sign/application-documents/${p.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', body: { expiresIn: 99999 }, ...who })
  const s = await signOne(mine, { student: APP1 })
  assertEquals(s.res.status, 200)
  const up = s.upstream.find((c) => c.url.pathname.startsWith('/storage/'))!
  assertEquals(up.url.pathname, `/storage/v1/object/sign/application-documents/${mine}`)
  assertEquals(JSON.parse(up.body).expiresIn, 3600)
  assertEquals((await signOne('applications/REF-2/1700000000001_passport.pdf', { student: APP1 })).res.status, 403)
  assertEquals((await signOne('applications/REF-2/x.pdf', { admin: true })).res.status, 200)
  assertEquals((await signOne(mine, {})).res.status, 401)
  assertEquals((await signOne(mine, { teacher: T1 })).res.status, 403)
  assertEquals((await send('__storage/object/sign/export-files/a.pdf', { method: 'POST', admin: true, body: {} })).res.status, 403)
  assertEquals((await send('__storage/object/sign/application-documents/../x', { method: 'POST', admin: true, body: {} })).res.status, 403)
  const batch = await send('__storage/object/sign/application-documents', { method: 'POST', student: APP1, body: { paths: [mine, 'other/y.pdf'], expiresIn: 60 } })
  assertEquals(batch.res.status, 403)
  assertEquals((await send('__storage/object/application-documents', { method: 'DELETE', student: APP1, body: { prefixes: [mine] } })).res.status, 403)
  const del = await send('__storage/object/application-documents', { method: 'DELETE', admin: true, body: { prefixes: [mine] } })
  assertEquals(del.res.status, 200)
  assertEquals(del.upstream.find((c) => c.url.pathname.startsWith('/storage/'))!.method, 'DELETE')
  lookupRows = () => undefined
})

Deno.test('graduates: the Student Hub tables are closed, the student page tables stay open', async () => {
  let status = 'graduated'
  lookupRows = (path) => path === 'students' ? [{ id: S1, student_id: 'ACNHS-1000001', email: 's1@acnhs.am', status }] : undefined
  clearGradeCaches(); clearAppCache()
  const notes = await send('published_notes', { student: APP1 })
  assertEquals([notes.res.status, notes.json], [200, []])
  assert(!notes.upstream.some((c) => c.url.pathname.endsWith('/published_notes')))
  const join = await send('video_call_lobby', { student: APP1, method: 'POST', body: { user_id: APP1, session_code: 'R' } })
  assertEquals([join.res.status, join.json.code], [403, 'hub_closed'])
  for (const table of ['invoices', 'student_grades', 'profile_update_requests', 'student_form_submissions', 'students', 'application_light']) {
    const r = await send(table, { student: APP1 })
    assertEquals([table, r.res.status, r.upstream.some((c) => c.url.pathname.endsWith('/' + table))], [table, 200, true])
  }
  status = 'active'
  clearAppCache()
  assert((await send('published_notes', { student: APP1 })).upstream.some((c) => c.url.pathname.endsWith('/published_notes')))
  lookupRows = () => undefined
})

Deno.test('application_light: read-only; admins see every row, a student only their own, teachers none', async () => {
  assertEquals((await send('application_light', { admin: true, query: 'select=*&id=eq.x' })).res.status, 200)
  assertEquals((await send('application_light', { admin: true, method: 'PATCH', query: 'id=eq.x', body: { status: 'x' } })).res.status, 405)
  assertEquals((await send('application_light', { student: APP1, method: 'PATCH', query: 'id=eq.x', body: { payload: {} } })).res.status, 405)
  assertEquals((await send('application_light', { student: APP1, query: 'select=*' })).upstream[0].url.searchParams.getAll('id'), [`eq.${APP1}`])
  assertEquals((await send('application_documents', { student: APP1, query: 'select=*' })).upstream[0].url.searchParams.getAll('id'), [`eq.${APP1}`])
  assertEquals((await send('application_documents', { admin: true, method: 'DELETE', query: 'id=eq.x' })).res.status, 405)
  assertEquals((await send('application_light', { teacher: T1 })).json, [])
  assertEquals((await send('application_light')).res.status, 401)
})

Deno.test('learning/finance tables: own rows for students, staff views for teachers, office fields stay with the office', async () => {
  clearGradeCaches(); clearAppCache()
  lookupRows = (path, q) => {
    if (path === 'saved_test_sessions' && q.get('id') === 'eq.someone-elses') return [{ student_id: 'other@acnhs.am' }]
    if (path === 'saved_test_sessions' && q.get('id') === 'eq.mine') return [{ student_id: 'ACNHS-1000001' }]
    return undefined
  }
  const inv = await send('invoices', { student: APP1, query: 'select=*&student_id=eq.ACNHS-1000001' })
  assert(inv.upstream[0].url.searchParams.getAll('student_id')[1].includes('"ACNHS-1000001"'))
  assertEquals((await send('invoices', { student: APP1, method: 'PATCH', query: 'id=eq.1', body: { status: 'paid', notes: 'x' } })).res.status, 403)
  const rc = await send('invoices', { student: APP1, method: 'PATCH', query: 'id=eq.1', body: { payment_receipts: [] } })
  assertEquals(rc.res.status, 200)
  assert(rc.upstream[0].url.searchParams.get('student_id')!.startsWith('in.('))
  // tests: own e-mail / code only; an upsert cannot take over another person's saved session
  assertEquals((await send('test_attempts', { student: APP1, method: 'POST', body: { student_id: 'other@acnhs.am', score_percent: 100 } })).res.status, 403)
  assertEquals((await send('test_attempts', { student: APP1, method: 'POST', body: { student_id: 'ACNHS-1000001', score_percent: 70 } })).res.status, 200)
  const up = { method: 'POST', headers: { prefer: 'resolution=merge-duplicates' } }
  assertEquals((await send('saved_test_sessions', { ...up, student: APP1, body: { id: 'someone-elses', student_id: 'ACNHS-1000001' } })).res.status, 403)
  assertEquals((await send('saved_test_sessions', { ...up, student: APP1, body: { id: 'mine', student_id: 'ACNHS-1000001' } })).res.status, 200)
  // teachers: cold-call results for everyone, nothing from finance; students: only their own cold-call answers
  assertEquals((await send('cold_call_responses', { teacher: T1 })).upstream[0].url.searchParams.getAll('student_id'), [])
  assertEquals((await send('invoices', { teacher: T1 })).json, [])
  assertEquals((await send('cold_call_sessions', { teacher: T1, method: 'POST', body: { teacher_email: 't2@acnhs.am' } })).res.status, 403)
  assertEquals((await send('cold_call_sessions', { teacher: T1, method: 'POST', body: { teacher_email: 't1@acnhs.am' } })).res.status, 200)
  assertEquals((await send('cold_call_responses', { student: APP1, method: 'POST', body: { student_id: S1, is_correct: true } })).res.status, 403)
  // reference data: a question can be flagged, never rewritten; admins only for the rest
  assertEquals((await send('test_questions', { student: APP1, method: 'PATCH', query: 'id=eq.q', body: { is_flagged: true } })).res.status, 200)
  assertEquals((await send('test_questions', { student: APP1, method: 'PATCH', query: 'id=eq.q', body: { correct_answers: ['A'] } })).res.status, 403)
  assertEquals((await send('portal_alerts', { teacher: T1, method: 'POST', body: { title: 'x' } })).res.status, 403)
  assertEquals((await send('registrations', { student: APP1 })).json, [])
  assertEquals((await send('profile_update_requests', { student: APP1, method: 'POST', body: { student_id: 'ACNHS-1000001', status: 'approved' } })).res.status, 403)
  assertEquals((await send('profile_update_requests', { student: APP1, method: 'POST', body: { student_id: 'ACNHS-1000001', status: 'pending', description: 'x' } })).res.status, 200)
  // viewer reads, never writes; nobody without a session
  assertEquals((await send('module_progress', { viewer: APP1 })).upstream.length, 1)
  assertEquals((await send('module_progress', { viewer: APP1, method: 'POST', body: { student_id: S1 } })).res.status, 403)
  assertEquals((await send('published_notes')).res.status, 401)
  // a uuid owner column is only compared with uuid-shaped ids (the student code would break the query)
  const notes = await send('published_notes', { student: APP1 })
  assertEquals(notes.upstream[0].url.searchParams.get('student_id'), `in.("${APP1}","${S1}")`)
  assertEquals((await send('video_call_chat', { student: APP1 })).res.status, 403)
  assertEquals((await send('video_call_chat', { student: APP1, query: 'session_id=eq.s1' })).res.status, 200)
  const adm = await send('registrations', { admin: true, method: 'DELETE', query: 'id=eq.1' })
  assertEquals([adm.res.status, adm.upstream[0].url.search], [200, '?id=eq.1'])
  lookupRows = () => undefined
})

Deno.test('saved video overlays: shared by admins and teachers, closed to students, viewers and the public', async () => {
  clearGradeCaches(); clearAppCache()
  const row = { name: 'Dr. A', title: 'Dr. A', subtitle: 'Anatomy', title_align: 'right', logo: 'acnhs-seal', logo_scale: 18, logo_x: 97, logo_y: 5 }
  assertEquals((await send('video_overlay_presets', { teacher: T1 })).res.status, 200)
  assertEquals((await send('video_overlay_presets', { teacher: T1, method: 'POST', body: row })).res.status, 200)
  assertEquals((await send('video_overlay_presets', { teacher: T1, method: 'PATCH', query: 'id=eq.p1', body: { subtitle: 'Physiology' } })).res.status, 200)
  assertEquals((await send('video_overlay_presets', { teacher: T1, method: 'POST', body: { ...row, id: 'chosen', created_at: 'x' } })).res.status, 403)
  assertEquals((await send('video_overlay_presets', { student: APP1 })).json, [])
  assertEquals((await send('video_overlay_presets', { student: APP1, method: 'POST', body: row })).res.status, 403)
  assertEquals((await send('video_overlay_presets', { viewer: APP1 })).json, [])
  assertEquals((await send('video_overlay_presets')).res.status, 401)
  assertEquals((await send('video_overlay_presets', { admin: true, method: 'DELETE', query: 'id=eq.p1' })).res.status, 200)
})

Deno.test('camera-off pictures: each instructor manages only their own; closed to students, viewers and the public', async () => {
  clearGradeCaches(); clearAppCache()
  const img = 'data:image/jpeg;base64,AAAA'
  const mine = await send('video_camera_off_images', { teacher: T1 })
  assertEquals([mine.res.status, mine.upstream[0].url.search.includes(`owner_id=in.`) && mine.upstream[0].url.search.includes(T1)], [200, true])
  assertEquals((await send('video_camera_off_images', { teacher: T1, method: 'POST', body: { owner_id: T1, image: img } })).res.status, 200)
  assertEquals((await send('video_camera_off_images', { teacher: T1, method: 'POST', body: { owner_id: T2, image: img } })).res.status, 403)
  assertEquals((await send('video_camera_off_images', { teacher: T1, method: 'POST', body: { owner_id: T1, image: img, extra: 1 } })).res.status, 403)
  const del = await send('video_camera_off_images', { teacher: T1, method: 'DELETE', query: `owner_id=eq.${T1}` })
  assertEquals([del.res.status, del.upstream[0].url.search.includes(T1)], [200, true])
  assertEquals((await send('video_camera_off_images', { student: APP1 })).json, [])
  assertEquals((await send('video_camera_off_images', { student: APP1, method: 'POST', body: { owner_id: APP1, image: img } })).res.status, 403)
  assertEquals((await send('video_camera_off_images', { viewer: APP1 })).json, [])
  assertEquals((await send('video_camera_off_images')).res.status, 401)
  assertEquals((await send('video_camera_off_images', { admin: true, method: 'POST', body: { owner_id: 'admin-1', image: img } })).res.status, 200)
})

Deno.test('inserts as supabase-js sends them (?columns=) work; a listed column missing from the body is refused', async () => {
  clearGradeCaches(); clearAppCache()
  const cols = 'columns=%22session_id%22%2C%22host_user_id%22%2C%22status%22'
  const ok = await send('video_call_sessions', { teacher: T1, method: 'POST', query: cols, body: [{ session_id: 's1', host_user_id: T1, status: 'live' }] })
  assertEquals(ok.res.status, 200)
  const sneaky = await send('video_call_sessions', { teacher: T1, method: 'POST', query: cols + '%2C%22room_code%22', body: [{ session_id: 's1', host_user_id: T1, status: 'live' }] })
  assertEquals(sneaky.res.status, 403)
  lookupRows = (path) => path === 'applications' ? [{ control_number: 'ACN-2026-1', questionnaire_invited_at: '2026-02-08T10:00:00Z' }] : undefined
  const q = await send('enrollment_questionnaires', { headers: { 'x-portal-token': await signPortalToken(SECRET, { id: APP1, role: 'applicant' }) }, method: 'POST', query: 'columns=%22application_id%22%2C%22questionnaire_data%22', body: [{ application_id: APP1, questionnaire_data: {} }] })
  assertEquals(q.res.status, 200)
})

Deno.test('payments and invoices: of all administrators only the owner account, whatever the token or the request claims', async () => {
  clearGradeCaches(); clearAppCache()
  const refused = async (what: string, table: string, opts: Parameters<typeof send>[1]) => {
    const r = await send(table, opts)
    assertEquals([what, r.res.status, r.json?.code], [what, 403, 'owner_only'])
    assert(!r.upstream.some((c) => c.url.pathname.endsWith('/' + table)), what)
  }
  for (const table of FINANCE_TABLES) {
    for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']) {
      const body = method === 'GET' ? undefined : { id: 'x' }
      await refused(`${method} ${table}`, table, { admin: true, method, query: 'id=eq.x', body })
      // a super admin, and an account that carries the owner's address and role in its token
      await refused(`${method} ${table} as super admin`, table, { admin: { id: ADMIN, email: 'hrachfilm@gmail.com', role: 'super_admin' }, method, query: 'id=eq.x', body })
      const own = await send(table, { admin: { id: OWNER, email: 'hrachfilm@gmail.com' }, method, query: 'id=eq.x', body })
      assertEquals([table, method, own.res.status, own.upstream.length], [table, method, 200, 1])
    }
    assertEquals((await send(table, { admin: true, method: 'HEAD' })).res.status, 403)
    // nobody without a session, a forged or altered token, or a request that only says who it is
    assertEquals((await send(table)).res.status, 401)
    const forged = await signAdminToken('another-secret-another-secret-0123456789', { id: OWNER, email: 'hrachfilm@gmail.com', role: 'super_admin' })
    const real = await signAdminToken(SECRET, { id: ADMIN, email: 'admin@acnhs.am', role: 'admin' })
    const altered = btoa(JSON.stringify({ sub: OWNER, email: 'hrachfilm@gmail.com', role: 'super_admin', iat: 1, exp: 9999999999 })).replace(/=+$/, '') + '.' + real.split('.')[1]
    const expired = await signAdminToken(SECRET, { id: OWNER, email: 'hrachfilm@gmail.com', role: 'super_admin' }, 60, Date.now() - 3_600_000)
    for (const token of [forged, altered, expired, OWNER]) assertEquals((await send(table, { headers: { 'x-admin-token': token } })).res.status, 401)
    for (const headers of [{ 'x-owner-id': OWNER, 'x-owner-role': 'super_admin' }, { authorization: 'Bearer service' }] as Record<string, string>[]) assertEquals((await send(table, { headers })).res.status, 401)
    await refused(`${table} with owner headers`, table, { admin: true, headers: { 'x-owner-id': OWNER, 'x-owner-role': 'super_admin' } })
    // teachers and the test viewer never receive a row
    for (const who of [{ teacher: T1 }, { viewer: APP1 }]) {
      const r = await send(table, who)
      assert(!r.upstream.some((c) => c.url.pathname.endsWith('/' + table)), table)
      assert(r.res.status === 401 || (r.res.status === 200 && r.json.length === 0), table)
    }
  }
  // other tables stay as they were for administrators, but cannot be used to reach finance data
  assertEquals((await send('students', { admin: true, query: 'select=*,application:applications(id)' })).res.status, 200)
  for (const select of ['*,invoices(*)', '*,inv:invoices!inner(total)', '*, "invoices" (*)', 'id,applications(id,monthly_expenses(*))']) {
    assertEquals((await send('students', { admin: true, query: 'select=' + encodeURIComponent(select) })).res.status, 403, select)
  }
})

Deno.test('payments and invoices: the owner is looked up for every request, and no answer means no', async () => {
  let lookups = 0
  let rows: unknown[] = [{ id: OWNER }]
  lookupRows = (path, q) => {
    if (path !== 'admin_users' || !q.has('is_primary')) return undefined
    lookups++
    assertEquals([q.get('id'), q.get('status'), q.get('is_primary')], [`eq.${OWNER}`, 'eq.active', 'is.true'])
    return rows
  }
  const owner = { admin: { id: OWNER } }
  assertEquals((await send('invoices', owner)).res.status, 200)
  assertEquals((await send('invoices', owner)).res.status, 200)
  assertEquals(lookups, 4)   // one per request (this test database is read twice for every lookup)
  rows = []   // switched off, or no longer the owner: closed at once, without waiting for the cached session check
  assertEquals((await send('invoices', owner)).res.status, 403)
  rows = [{ id: ADMIN }]
  assertEquals((await send('invoices', owner)).res.status, 403)
  const down = { ...deps, fetchFn: (async (input: string | URL | Request) => String(input).includes('is_primary') ? new Response('', { status: 500 }) : deps.fetchFn(input as string)) as typeof fetch }
  const token = await signAdminToken(SECRET, { id: OWNER, email: 'hrachfilm@gmail.com', role: 'super_admin' })
  assertEquals((await handleAdminData(new Request('https://fn.example/functions/v1/admin-data/invoices', { headers: { 'x-admin-token': token } }), down)).status, 503)
  lookupRows = () => undefined
})

Deno.test('payments and invoices: a student still sees their own, also in a browser where an administrator was signed in', async () => {
  clearGradeCaches(); clearAppCache()
  const r = await send('invoices', { student: APP1, admin: true, query: 'select=*' })
  assertEquals(r.res.status, 200)
  assert(r.upstream[0].url.searchParams.get('student_id')!.startsWith('in.('))
  assertEquals((await send('monthly_expenses', { student: APP1 })).res.status, 401)
})
