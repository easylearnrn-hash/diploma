// deno test supabase/functions/generate-livekit-token/handler.test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { signAdminToken } from '../_shared/admin-token.ts'
import { signPortalToken } from '../_shared/send-policy.ts'
import { handleLiveKitToken } from './handler.ts'

const SECRET = 'test-secret-test-secret-test-secret-0123456789'
const STUDENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const TEACHER = '11111111-1111-4111-8111-111111111111'
const ADMIN = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
const STUDENT2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
const OUTSIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9'
let sessionStatus = 'live'
let lobbyStatus = 'waiting'
let studentStatus = 'active'
const writes: string[] = []
const fetchFn: typeof fetch = async (input, init) => {
  const u = new URL(String(input))
  if (u.pathname.startsWith('/storage/v1/object/sign/')) {
    const paths = JSON.parse(String(init?.body)).paths as string[]
    return new Response(JSON.stringify(paths.map((p) => ({ path: p, signedURL: `/object/sign/application-documents/${p}?token=t` }))))
  }
  if (init?.method === 'PATCH' || init?.method === 'POST') { writes.push(`${init.method} ${u.pathname}${u.search} ${init.body}`); return new Response('{}') }
  const t = u.pathname.replace('/rest/v1/', '')
  const j = (v: unknown) => new Response(JSON.stringify(v))
  if (t === 'admin_users') return j(String(u.searchParams.get('id')).includes(ADMIN) ? [{ id: ADMIN }] : [])
  if (t === 'teachers') return j(String(u.searchParams.get('id')).includes(TEACHER) ? [{ id: TEACHER }] : [])
  if (t === 'video_camera_off_images') return j(String(u.searchParams.get('owner_id')).includes(TEACHER) ? [{ owner_id: TEACHER, image: 'data:image/png;base64,TEACH' }] : [])
  if (t === 'applications') return j([
    { id: STUDENT, url: 'https://db/storage/v1/object/public/application-documents/applicant-photos/s1.jpg', meta: null, photo: null },
    { id: STUDENT2, url: null, meta: null, photo: null },
  ].filter((a) => String(u.searchParams.get('id')).includes(a.id)))
  if (t === 'application_secrets') return j([{ login_disabled: false }])
  if (t === 'students') return j([{ id: 'srec-1', student_id: 'ACNHS-1', email: 'a.b@acnhs.am', status: studentStatus }])
  if (t === 'video_call_sessions') return j(u.searchParams.get('room_code') === 'eq.ROOM-1' ? [{ session_id: 's', status: sessionStatus, host_user_id: TEACHER }] : [])
  if (t === 'video_call_lobby') {
    if (u.searchParams.get('select') === 'user_id') return j([{ user_id: STUDENT }, { user_id: STUDENT2 }].filter((r) => String(u.searchParams.get('user_id')).includes(r.user_id)))
    return j([{ status: lobbyStatus }])
  }
  return j([])
}
const deps = { env: (k: string) => ({ ADMIN_TOKEN_SECRET: SECRET, LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'svc' } as Record<string, string>)[k], fetchFn, sign: async (id: string) => `tok-for-${id}`, adminSign: async () => 'admin-jwt' }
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
  studentStatus = 'graduated'
  assertEquals((await (await ask(student)).json()).code, 'hub_closed')
  studentStatus = 'active'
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

Deno.test('remove a participant: admins and the hosting teacher only; disconnects, marks them gone, optional rejoin block', async () => {
  sessionStatus = 'live'
  const admin = { 'x-admin-token': await signAdminToken(SECRET, { id: ADMIN, email: 'a@acnhs.am', role: 'admin' }) }
  const teacher = { 'x-portal-token': await signPortalToken(SECRET, { id: TEACHER, role: 'teacher' }) }
  const student = { 'x-portal-token': await signPortalToken(SECRET, { id: STUDENT, role: 'student' }) }
  const removeBody = (block: boolean) => ({ roomName: 'ROOM-1', action: 'remove', identity: 'stu-9', block })

  writes.length = 0
  let res = await ask(admin, removeBody(true))
  assertEquals(res.status, 200)
  assertEquals((await res.json()).ok, true)
  assertEquals(writes.length, 3)
  assertEquals(writes[0].startsWith('POST /twirp/livekit.RoomService/RemoveParticipant'), true)
  assertEquals(writes[0].includes('"identity":"stu-9"'), true)
  assertEquals(writes[1].includes('video_call_participants') && writes[1].includes('participant_user_id=eq.stu-9') && writes[1].includes('"is_present":false'), true)
  assertEquals(writes[2].includes('video_call_lobby') && writes[2].includes('"status":"denied"'), true)

  writes.length = 0
  assertEquals((await ask(teacher, removeBody(false))).status, 200)
  assertEquals(writes.length, 2)

  assertEquals((await ask(student, removeBody(false))).status, 403)
  assertEquals((await ask({}, removeBody(false))).status, 401)
  assertEquals((await ask(admin, { roomName: 'ROOM-1', action: 'remove', identity: ADMIN })).status, 400)
  assertEquals((await ask(admin, { roomName: 'ROOM-1', action: 'remove', identity: 'bad id"' })).status, 400)
})

Deno.test('camera-off pictures: staff pictures (or the logo), ID photos of students admitted to the class only, for class members', async () => {
  sessionStatus = 'live'; lobbyStatus = 'admitted'
  const student = { 'x-portal-token': await signPortalToken(SECRET, { id: STUDENT, role: 'student' }) }
  const admin = { 'x-admin-token': await signAdminToken(SECRET, { id: ADMIN, email: 'a@acnhs.am', role: 'admin' }) }
  const body = { roomName: 'ROOM-1', action: 'cameraOff', identities: [TEACHER, ADMIN, STUDENT, STUDENT2, OUTSIDER, 'bad"id'] }
  const res = await ask(student, body)
  assertEquals(res.status, 200)
  const { images } = await res.json()
  assertEquals(images[TEACHER], { kind: 'staff', src: 'data:image/png;base64,TEACH' })
  assertEquals(images[ADMIN], { kind: 'staff', src: null })
  assertEquals(images[STUDENT], { kind: 'photo', src: 'https://db/storage/v1/object/sign/application-documents/applicant-photos/s1.jpg?token=t' })
  assertEquals(images[STUDENT2], { kind: 'photo', src: null })
  assertEquals(OUTSIDER in images, false)
  assertEquals(Object.keys(images).length, 4)
  assertEquals((await ask(admin, body)).status, 200)
  // only people allowed in the class may ask
  assertEquals((await ask({}, body)).status, 401)
  lobbyStatus = 'waiting'
  assertEquals((await ask(student, body)).status, 403)
  sessionStatus = 'ended'
  assertEquals((await ask(admin, body)).status, 404)
})
