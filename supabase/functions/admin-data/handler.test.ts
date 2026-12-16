// deno test supabase/functions/admin-data/handler.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { signAdminToken } from '../_shared/admin-token.ts'
import { signPortalToken } from '../_shared/send-policy.ts'
import { handleAdminData } from './handler.ts'
import { clearGradeCaches } from './grade-access.ts'

const SECRET = 'test-secret-test-secret-test-secret-0123456789'
const BASE = 'https://db.example'
const T1 = '11111111-1111-4111-8111-111111111111'   // teaches ENG 101 (Semester 1)
const T2 = '22222222-2222-4222-8222-222222222222'   // teaches NUR101
const T3 = '33333333-3333-4333-8333-333333333333'   // no courses
const T4 = '44444444-4444-4444-8444-444444444444'   // inactive
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'   // enrolled in ENG 101 and NUR101
const S2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'   // enrolled in ENG 101
const S3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'   // not enrolled anywhere
const APP1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'  // S1's application (student portal token subject)
const ADMIN = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'

interface Call { method: string; url: URL; headers: Headers; body: string }
let calls: Call[] = []
let lookupRows: (path: string, q: URLSearchParams) => unknown[] | undefined = () => undefined

function db(path: string, q: URLSearchParams): unknown[] | undefined {
  const custom = lookupRows(path, q)
  if (custom) return custom
  const id = (q.get('id') || '').replace(/^eq\./, '')
  if (path === 'admin_users') return id === ADMIN ? [{ id }] : []
  if (path === 'teachers') {
    const all: Record<string, unknown> = {
      [T1]: { id: T1, full_name: 'Արմեն Teacher', email: 't1@acnhs.am', active: true },
      [T2]: { id: T2, full_name: 'T Two', email: 't2@acnhs.am', active: true },
      [T3]: { id: T3, full_name: 'T Three', email: 't3@acnhs.am', active: true },
      [T4]: { id: T4, full_name: 'T Four', email: 't4@acnhs.am', active: false },
    }
    return all[id] ? [all[id]] : []
  }
  if (path === 'courses') {
    const t = (q.get('teacher_id') || '').replace(/^eq\./, '')
    return [
      { code: 'ENG 101', semester: 'Semester 1', teacher_id: T1 },
      { code: 'NUR101', semester: 'Semester 1', teacher_id: T2 },
    ].filter((c) => c.teacher_id === t)
  }
  if (path === 'course_enrollments') {
    return [
      { course_code: 'ENG 101', semester: 'Semester 1', enrolled_group_ids: ['g1'] },
      { course_code: 'ENG 101', semester: 'Semester 9', enrolled_group_ids: ['g3'] },   // another offering: not T1's
      { course_code: 'NUR101', semester: 'Semester 1', enrolled_group_ids: ['g2'] },
    ]
  }
  if (path === 'student_groups') return [{ id: 'g1', student_ids: [S1, S2] }, { id: 'g2', student_ids: [S1] }, { id: 'g3', student_ids: [S3] }]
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

async function send(table: string, opts: { method?: string; query?: string; body?: unknown; teacher?: string; student?: string; viewer?: string; admin?: boolean; headers?: Record<string, string> } = {}) {
  const headers = new Headers({ origin: 'https://www.acnhs.am', accept: 'application/json', ...(opts.headers || {}) })
  if (opts.admin) headers.set('x-admin-token', await signAdminToken(SECRET, { id: ADMIN, email: 'admin@acnhs.am', role: 'admin' }))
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
  assertEquals(scope(upstream[0].url), [`(and(course_code.eq."ENG 101",student_id.in.(${S1},${S2})))`])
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
  const { res, upstream } = await send('student_grades', { teacher: T1, method: 'POST', body: { student_id: S2, course_code: 'ENG 101', grade: 'A', letter_grade: 'A', grade_points: 4 }, headers: { 'x-acnhs-actor': btoa('{"role":"admin"}') } })
  assertEquals(res.status, 200)
  const actor = actorOf(upstream[0].headers)
  assertEquals(actor.role, 'teacher')
  assertEquals(actor.id, T1)
  assertEquals(actor.name, 'Արմեն Teacher')   // UTF-8 survives the header
})

Deno.test('teacher cannot grade other courses, unenrolled students, or pick the row id', async () => {
  clearGradeCaches()
  for (const body of [
    { student_id: S1, course_code: 'NUR101', grade: 'A' },           // another instructor's course
    { student_id: S3, course_code: 'ENG 101', grade: 'A' },          // not enrolled (only in another offering of the code)
    { id: '99999999-9999-4999-8999-999999999999', student_id: S1, course_code: 'ENG 101', grade: 'A' },
    [{ student_id: S1, course_code: 'ENG 101' }, { student_id: S1, course_code: 'NUR101' }],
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
})

Deno.test('teacher update/delete is limited to their scope; moving a grade out is refused', async () => {
  clearGradeCaches()
  const up = await send('student_grades', { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { letter_grade: 'B', grade: 'B', grade_points: 3 } })
  assertEquals(up.res.status, 200)
  assertEquals(scope(up.upstream[0].url).length, 1)
  lookupRows = (path, q) => (path === 'student_grades' && q.get('select') === 'course_code,student_id' ? [{ course_code: 'ENG 101', student_id: S1 }] : undefined)
  const move = await send('student_grades', { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { course_code: 'NUR101', grade: 'A' } })
  assertEquals(move.res.status, 403)
  const keep = await send('student_grades', { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { course_code: 'ENG 101', student_id: S1, grade: 'A' } })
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
  assertEquals((await send('student_grades', { teacher: T3, method: 'POST', body: { student_id: S1, course_code: 'ENG 101' } })).res.status, 403)
  assertEquals((await send('student_grades', { teacher: T4 })).res.status, 401)
})

Deno.test('a teacher teaching two courses manages each with its own roster', async () => {
  clearGradeCaches()
  lookupRows = (path, q) => (path === 'courses' && q.get('teacher_id') === `eq.${T1}` ? [{ code: 'ENG 101', semester: 'Semester 1' }, { code: 'NUR101', semester: 'Semester 1' }] : undefined)
  const r = await send('student_grades', { teacher: T1 })
  assertEquals(scope(r.upstream[0].url), [`(and(course_code.eq."ENG 101",student_id.in.(${S1},${S2})),and(course_code.eq."NUR101",student_id.in.(${S1})))`])
  assertEquals((await send('student_grades', { teacher: T1, method: 'POST', body: { student_id: S2, course_code: 'NUR101' } })).res.status, 403)
  lookupRows = () => undefined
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
  for (const table of ['courses', 'course_enrollments', 'student_groups', 'teachers']) {
    assertEquals((await send(table, { teacher: T1, method: 'PATCH', query: 'id=eq.x', body: { teacher_id: T1 } })).res.status, 401, table)
    assertEquals((await send(table, { method: 'POST', body: {} })).res.status, 401, table)
    assertEquals((await send(table, { admin: true, method: 'PATCH', query: 'id=eq.x', body: { name: 'x' } })).res.status, 200, table)
    assertEquals((await send(table, { admin: true })).res.status, 403, table)   // reads are not routed through the gateway
  }
  assertEquals((await send('student_grades')).res.status, 401)
  assertEquals((await send('email_history', { teacher: T1 })).res.status, 401)
})

Deno.test('teacher scope is not taken from a forged token', async () => {
  clearGradeCaches()
  const forged = (await signPortalToken('another-secret-another-secret-another-secret', { id: T1, role: 'teacher' }))
  const r = await send('student_grades', { headers: { 'x-portal-token': forged } })
  assertEquals(r.res.status, 401)
  assert(r.upstream.length === 0)
})
