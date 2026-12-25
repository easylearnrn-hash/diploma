// deno test supabase/functions/portal-auth/handler.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { sha256Hex } from '../_shared/password.ts'
import { verifyPortalToken } from '../_shared/send-policy.ts'
import { loginFilters, normalizeDob } from './applicant-access.ts'
import { handlePortalAuth } from './handler.ts'

const SECRET = 'test-secret-test-secret-test-secret-0123456789'
const APP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const APP_ROW = {
  id: APP, reference_number: 'REF-1', control_number: 'ACN-2026-104155', applicant_name: 'Ani Test', status: 'ENROLLED',
  username: 'a.test', email: 'ani@example.com', institutional_email: 'a.test@acnhs.am', payload: { dateOfBirth: 'February 12, 2003', passport: 'AN123', documents: [{ data: 'base64' }], applicantPhoto: 'base64' },
  date_of_birth: null, verification_hash: 'SHA256-ABC123', questionnaire_invited_at: null as string | null,
}
let pwHash = ''
let n = 0

const fetchFn: typeof fetch = async (input) => {
  const url = new URL(String(input))
  const path = url.pathname.replace('/rest/v1/', '')
  const q = url.searchParams
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 })
  if (path === 'application_secrets') return json(q.get('select')?.includes('password_hash') ? [{ password_hash: pwHash, must_change: false }] : [{ login_disabled: false, application_view_disabled: false }])
  if (path === 'applications') {
    const hit = q.get('username') === 'eq.a.test' || q.get('control_number') === `eq.${APP_ROW.control_number}` || q.get('id') === `eq.${APP}`
    return json(hit ? [APP_ROW] : [])
  }
  if (path === 'students') return json([{ id: 's1', student_id: 'ACNHS-1', application_id: APP }])
  return json([])
}

const deps = { env: (k: string) => ({ ADMIN_TOKEN_SECRET: SECRET, SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'svc' } as Record<string, string>)[k], fetchFn, sleep: async () => {} }

async function call(body: Record<string, unknown>) {
  const res = await handlePortalAuth(new Request('https://fn.example/portal-auth', {
    method: 'POST', headers: { origin: 'https://www.acnhs.am', 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${++n}` }, body: JSON.stringify(body),
  }), deps)
  return { status: res.status, json: await res.json() }
}

Deno.test('student-login: the record comes back only with the right password; unknown and wrong look the same', async () => {
  pwHash = await sha256Hex('right-password')
  const right = await sha256Hex('right-password')
  const wrong = await sha256Hex('wrong')
  const unknown = await call({ action: 'student-login', identifier: 'nobody@acnhs.am', passwordHash: right })
  const bad = await call({ action: 'student-login', identifier: 'a.test@acnhs.am', passwordHash: wrong })
  assertEquals(unknown.json, { ok: true, match: false })
  assertEquals(bad.json, { ok: true, match: false })
  const ok = await call({ action: 'student-login', identifier: 'A.Test@acnhs.am', passwordHash: right })
  assertEquals([ok.json.match, ok.json.application.id, ok.json.student.student_id], [true, APP, 'ACNHS-1'])
  assertEquals((await verifyPortalToken(SECRET, ok.json.token))?.role, 'student')
  const app = await call({ action: 'student-login', identifier: 'a.test', passwordHash: right, mode: 'application' })
  assertEquals(app.json.match, true)
  // The files and photo stored in the payload stay on the server; the rest of it is still there
  assertEquals(app.json.application.payload, { dateOfBirth: 'February 12, 2003', passport: 'AN123' })
})

Deno.test('applicant-open: control number + date of birth, or the e-mailed key, gives a limited applicant session', async () => {
  const ok = await call({ action: 'applicant-open', control: 'acn-2026-104155', dateOfBirth: '2003-02-12' })
  assertEquals(ok.status, 200)
  assertEquals((await verifyPortalToken(SECRET, ok.json.token))?.role, 'applicant')
  assertEquals(ok.json.application.payload, undefined)
  assertEquals((await call({ action: 'applicant-open', control: 'ACN-2026-104155', dateOfBirth: '2003-12-02' })).status, 404)
  assertEquals((await call({ action: 'applicant-open', control: 'ACN-2026-104156', dateOfBirth: '2003-02-12' })).status, 404)
  assertEquals((await call({ action: 'applicant-open', applicationId: APP, key: 'SHA256-ABC123' })).status, 200)
  assertEquals((await call({ action: 'applicant-open', applicationId: APP, key: 'SHA256-ABC124' })).status, 404)
  assertEquals((await call({ action: 'applicant-open', control: 'ACN-2026-104155' })).status, 400)
  // The enrollment questionnaire opens only after the invitation, and says so only to the applicant themselves
  const form = { action: 'applicant-open', control: 'ACN-2026-104155', dateOfBirth: '2003-02-12', form: 'questionnaire' }
  const early = await call(form)
  assertEquals([early.status, early.json.code, early.json.token], [403, 'not_invited', undefined])
  assertEquals((await call({ ...form, dateOfBirth: '2003-12-02' })).json.code, 'not_found')
  APP_ROW.questionnaire_invited_at = '2026-02-08T10:00:00Z'
  assertEquals((await call(form)).status, 200)
  APP_ROW.questionnaire_invited_at = null
})

Deno.test('typed identifiers cannot carry PostgREST operators; dates of birth in the stored formats are understood', () => {
  assertEquals(loginFilters('x,or(id.neq.0)@acnhs.am', 'portal'), [])
  assertEquals(loginFilters('someone@gmail.com', 'portal'), [])
  assert(loginFilters('a_b@acnhs.am', 'portal').some((f) => f.includes('a%5C_b')))
  assertEquals(normalizeDob('February 12, 2003'), '2003-02-12')
  assertEquals(normalizeDob('May 9, 2001'), '2001-05-09')
  assertEquals(normalizeDob('2003-02-12T00:00:00Z'), '2003-02-12')
  assertEquals(normalizeDob('12.02.2003'), '2003-02-12')
  assertEquals(normalizeDob('02/13/2003'), '2003-02-13')
  assertEquals(normalizeDob('31.02.x'), '')
})

Deno.test('the old shared default password no longer opens an account or lets anyone set a new password', async () => {
  pwHash = await sha256Hex('Welcome2026!')
  const given = await sha256Hex('Welcome2026!')
  const login = await call({ action: 'student-login', identifier: 'a.test@acnhs.am', passwordHash: given })
  assertEquals([login.status, login.json.code, login.json.token], [403, 'default_password_blocked', undefined])
  const change = await call({ action: 'student-change-password', applicationId: APP, currentPasswordHash: given, newPassword: 'Mine-is-new-123' })
  assertEquals(change.json.code, 'default_password_blocked')
  pwHash = await sha256Hex('right-password')
})
