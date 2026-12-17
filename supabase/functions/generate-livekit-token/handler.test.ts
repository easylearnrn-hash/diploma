// deno test supabase/functions/generate-livekit-token/handler.test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { signAdminToken } from '../_shared/admin-token.ts'
import { signPortalToken } from '../_shared/send-policy.ts'
import { handleLiveKitToken } from './handler.ts'

const SECRET = 'test-secret-test-secret-test-secret-0123456789'
const STUDENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const TEACHER = '11111111-1111-4111-8111-111111111111'
const ADMIN = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
let sessionStatus = 'live'
let lobbyStatus = 'waiting'
const fetchFn: typeof fetch = async (input) => {
  const u = new URL(String(input))
  const t = u.pathname.replace('/rest/v1/', '')
  const j = (v: unknown) => new Response(JSON.stringify(v))
  if (t === 'admin_users') return j(u.searchParams.get('id') === `eq.${ADMIN}` ? [{ id: ADMIN }] : [])
  if (t === 'teachers') return j(u.searchParams.get('id') === `eq.${TEACHER}` ? [{ id: TEACHER }] : [])
  if (t === 'application_secrets') return j([{ login_disabled: false }])
  if (t === 'students') return j([{ id: 'srec-1', student_id: 'ACNHS-1', email: 'a.b@acnhs.am' }])
  if (t === 'video_call_sessions') return j(u.searchParams.get('room_code') === 'eq.ROOM-1' ? [{ session_id: 's', status: sessionStatus }] : [])
  if (t === 'video_call_lobby') return j([{ status: lobbyStatus }])
  return j([])
}
const deps = { env: (k: string) => ({ ADMIN_TOKEN_SECRET: SECRET, LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'svc' } as Record<string, string>)[k], fetchFn, sign: async (id: string) => `tok-for-${id}` }
const ask = (headers: Record<string, string>, body: Record<string, unknown> = { roomName: 'ROOM-1', participantIdentity: 'anyone', participantName: 'X' }) =>
  handleLiveKitToken(new Request('https://fn/generate-livekit-token', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), deps)

Deno.test('video tokens: signed-in people only, running classes only, students after admission, identity from the session', async () => {
  sessionStatus = 'live'; lobbyStatus = 'waiting'
  assertEquals((await ask({})).status, 401)
  const student = { 'x-portal-token': await signPortalToken(SECRET, { id: STUDENT, role: 'student' }) }
  assertEquals((await ask(student)).status, 403)
  lobbyStatus = 'admitted'
  const ok = await ask(student)
  assertEquals([ok.status, (await ok.json()).token], [200, `tok-for-${STUDENT}`])
  // the page's own id (student code) is kept; somebody else's id is replaced by the session's
  assertEquals((await (await ask(student, { roomName: 'ROOM-1', participantIdentity: 'ACNHS-1' })).json()).identity, 'ACNHS-1')
  assertEquals((await (await ask(student, { roomName: 'ROOM-1', participantIdentity: 'ACNHS-999' })).json()).identity, STUDENT)
  const teacher = { 'x-portal-token': await signPortalToken(SECRET, { id: TEACHER, role: 'teacher' }) }
  assertEquals((await (await ask(teacher)).json()).identity, TEACHER)
  const admin = { 'x-admin-token': await signAdminToken(SECRET, { id: ADMIN, email: 'a@acnhs.am', role: 'admin' }) }
  assertEquals((await ask(admin)).status, 200)
  assertEquals((await ask(admin, { roomName: 'NO-SUCH-ROOM' })).status, 404)
  sessionStatus = 'ended'
  assertEquals((await ask(teacher)).status, 404)
  const viewer = { 'x-portal-token': await signPortalToken(SECRET, { id: STUDENT, role: 'viewer' }) }
  assertEquals((await ask(viewer)).status, 401)
})
