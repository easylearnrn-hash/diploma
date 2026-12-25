// LiveKit access tokens for the ACNHS video classes (Videocall.html, videocall-student.html).
//
// Used to hand a 4-hour token for any room and any identity to anyone on the internet. Now:
//   - the caller must be signed in: an active admin (x-admin-token) or a teacher / student (x-portal-token)
//   - the room must be an existing class that has not ended (video_call_sessions.room_code)
//   - a student must have been admitted from the lobby (video_call_lobby: session_code, user_id = one of their ids, status admitted)
//   - the identity in the token is one of the signed-in person's own ids (the one the page uses when it is theirs), never someone else's
// action 'remove' (an admin, or the teacher hosting the class): disconnects a participant on the LiveKit server, marks them
//   as gone in video_call_participants and, with block, sets their lobby request to denied so they need approval to rejoin.
// action 'cameraOff' (anyone allowed in the class): the pictures shown in place of a camera that is off, for the identities asked
//   (at most 100): admins / instructors → their saved picture (video_camera_off_images; src null = show the ACNHS logo); students
//   admitted to this class → their ID photo from the application (a signed link, valid 6 h). Nobody else gets anything.

import { AccessToken } from 'npm:livekit-server-sdk@2'
import { verifyAdminToken } from '../_shared/admin-token.ts'
import { verifyPortalToken } from '../_shared/send-policy.ts'

type Row = Record<string, unknown>
export interface Deps {
  env: (n: string) => string | undefined; fetchFn: typeof fetch; now?: () => number
  sign?: (identity: string, name: string, room: string) => Promise<string>
  adminSign?: (room: string) => Promise<string>
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROOM_RE = /^[A-Za-z0-9_-]{3,64}$/
const IDENTITY_RE = /^[A-Za-z0-9@._:+-]{1,128}$/
const LIVEKIT_HOST = 'https://acnhs-6k7vywwh.livekit.cloud'
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-admin-token, x-portal-token',
}

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

async function rows(deps: Deps, path: string): Promise<Row[] | null> {
  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return null
  try {
    const res = await deps.fetchFn(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
    if (!res.ok) return null
    const data = await res.json()
    return Array.isArray(data) ? data as Row[] : null
  } catch (_e) {
    return null
  }
}

async function patchRows(deps: Deps, path: string, body: Row): Promise<boolean> {
  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return false
  try {
    const res = await deps.fetchFn(`${url}/rest/v1/${path}`, {
      method: 'PATCH',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(body),
    })
    return res.ok
  } catch (_e) {
    return false
  }
}

// LiveKit RoomService.RemoveParticipant (Twirp over HTTPS, authorised by a short room-admin token)
async function removeFromRoom(deps: Deps, room: string, identity: string): Promise<boolean> {
  let jwt: string
  if (deps.adminSign) jwt = await deps.adminSign(room)
  else {
    const at = new AccessToken(deps.env('LIVEKIT_API_KEY')!, deps.env('LIVEKIT_API_SECRET')!, { ttl: '2m' })
    at.addGrant({ roomAdmin: true, room })
    jwt = await at.toJwt()
  }
  const host = (deps.env('LIVEKIT_URL') || LIVEKIT_HOST).replace(/^wss:/, 'https:').replace(/\/$/, '')
  try {
    const res = await deps.fetchFn(`${host}/twirp/livekit.RoomService/RemoveParticipant`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, identity }),
    })
    return res.ok
  } catch (_e) {
    return false
  }
}

// Signed links (6 h) for public-style URLs of this project's storage (the buckets are private); other URLs are returned unchanged
async function signedLinks(deps: Deps, urls: string[]): Promise<Map<string, string>> {
  const base = (deps.env('SUPABASE_URL') || '').replace(/\/$/, '')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  const out = new Map<string, string>()
  const prefix = `${base}/storage/v1/object/public/`
  const byBucket: Record<string, { u: string; path: string }[]> = {}
  for (const u of urls) {
    if (!base || !u.startsWith(prefix)) { out.set(u, u); continue }
    const rest = u.slice(prefix.length).split(/[?#]/)[0]
    const i = rest.indexOf('/')
    if (i < 1) continue
    let path = rest.slice(i + 1)
    try { path = path.split('/').map(decodeURIComponent).join('/') } catch (_e) { /* keep as is */ }
    ;(byBucket[rest.slice(0, i)] ||= []).push({ u, path })
  }
  for (const [bucket, list] of Object.entries(byBucket)) {
    try {
      const res = await deps.fetchFn(`${base}/storage/v1/object/sign/${encodeURIComponent(bucket)}`, {
        method: 'POST',
        headers: { apikey: key!, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 21600, paths: list.map((x) => x.path) }),
      })
      if (!res.ok) continue
      const data = await res.json()
      if (Array.isArray(data)) data.forEach((d: Row, i: number) => {
        const s = d && !d.error ? String(d.signedURL || d.signedUrl || '') : ''
        if (s && list[i]) out.set(list[i].u, s.startsWith('http') ? s : `${base}/storage/v1${s.startsWith('/') ? '' : '/'}${s}`)
      })
    } catch (_e) { /* that bucket stays without pictures */ }
  }
  return out
}

async function cameraOffPictures(deps: Deps, room: string, hostId: string, asked: unknown): Promise<Response> {
  const ids = [...new Set((Array.isArray(asked) ? asked : []).map(String).filter((v) => IDENTITY_RE.test(v) && !/[",()\\]/.test(v)))].slice(0, 100)
  const images: Record<string, { kind: 'staff' | 'photo'; src: string | null }> = {}
  if (!ids.length) return reply({ images })
  const inList = (l: string[]) => encodeURIComponent(l.map((v) => `"${v}"`).join(','))
  const uuids = ids.filter((v) => UUID_RE.test(v))
  const [saved, teachers, admins, admitted] = await Promise.all([
    rows(deps, `video_camera_off_images?select=owner_id,image&owner_id=in.(${inList(ids)})`),
    uuids.length ? rows(deps, `teachers?select=id&id=in.(${inList(uuids)})`) : Promise.resolve([] as Row[]),
    uuids.length ? rows(deps, `admin_users?select=id&id=in.(${inList(uuids)})`) : Promise.resolve([] as Row[]),
    rows(deps, `video_call_lobby?select=user_id&session_code=eq.${encodeURIComponent(room)}&status=eq.admitted&user_id=in.(${inList(ids)})`),
  ])
  if (!saved || !teachers || !admins || !admitted) return reply({ error: 'Could not load the pictures' }, 503)
  const pictures = new Map(saved.map((r) => [String(r.owner_id), String(r.image || '')]))
  const staff = new Set([...teachers, ...admins].map((r) => String(r.id)))
  if (hostId && ids.includes(hostId)) staff.add(hostId)
  for (const id of ids) if (staff.has(id) || pictures.has(id)) images[id] = { kind: 'staff', src: /^data:image\//.test(pictures.get(id) || '') ? pictures.get(id)! : null }
  // students admitted to this class: the portrait from their application (a link; an embedded image only when there is no link)
  const students = [...new Set(admitted.map((r) => String(r.user_id)))].filter((id) => !images[id] && UUID_RE.test(id) && ids.includes(id))
  if (students.length) {
    const apps = await rows(deps, `applications?select=id,url:payload->>applicantPhotoUrl,meta:payload->applicantPhotoMeta->>url,photo:payload->>applicantPhoto&id=in.(${inList(students)})`)
    if (!apps) return reply({ error: 'Could not load the pictures' }, 503)
    const found = new Map<string, string>()
    for (const a of apps) {
      const src = [a.url, a.meta, a.photo].map((v) => (typeof v === 'string' ? v.trim() : '')).find((v) => /^https?:\/\//.test(v) || (/^data:image\//.test(v) && v.length <= 2000000))
      if (src) found.set(String(a.id), src)
    }
    const links = await signedLinks(deps, [...found.values()].filter((v) => /^https?:/.test(v)))
    for (const id of students) {
      const src = found.get(id) || ''
      images[id] = { kind: 'photo', src: src.startsWith('data:') ? src : (links.get(src) || null) }
    }
  }
  return reply({ images })
}

async function liveKitToken(deps: Deps, identity: string, name: string, room: string): Promise<string> {
  if (deps.sign) return deps.sign(identity, name, room)
  const at = new AccessToken(deps.env('LIVEKIT_API_KEY')!, deps.env('LIVEKIT_API_SECRET')!, { identity, name, ttl: '4h' })
  at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: true })
  return await at.toJwt()
}

export async function handleLiveKitToken(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)
  const now = (deps.now || Date.now)()
  let body: Row
  try { body = await req.json() } catch (_e) { return reply({ error: 'Invalid JSON body' }, 400) }
  const room = String(body.roomName || '').trim()
  if (!ROOM_RE.test(room)) return reply({ error: 'roomName is required' }, 400)
  const secret = deps.env('ADMIN_TOKEN_SECRET')
  if (!secret || secret.length < 32 || !deps.env('LIVEKIT_API_KEY') || !deps.env('LIVEKIT_API_SECRET')) return reply({ error: 'Video calls are not configured on the server' }, 503)

  // Who is asking
  let who: { role: 'admin' | 'teacher' | 'student'; id: string; ids: string[] } | null = null
  const admin = await verifyAdminToken(secret, req.headers.get('x-admin-token'), now)
  if (admin && UUID_RE.test(admin.sub)) {
    const a = await rows(deps, `admin_users?select=id&id=eq.${admin.sub}&status=eq.active&limit=1`)
    if (a === null) return reply({ error: 'Could not verify the session' }, 503)
    if (a.length) who = { role: 'admin', id: admin.sub, ids: [admin.sub, String(admin.email || '').toLowerCase()].filter(Boolean) }
  }
  if (!who) {
    const p = await verifyPortalToken(secret, req.headers.get('x-portal-token'), now)
    if (p && UUID_RE.test(p.sub) && (p.role === 'teacher' || p.role === 'student')) {
      if (p.role === 'teacher') {
        const t = await rows(deps, `teachers?select=id,email&id=eq.${p.sub}&active=eq.true&limit=1`)
        if (t === null) return reply({ error: 'Could not verify the session' }, 503)
        if (t.length) who = { role: 'teacher', id: p.sub, ids: [p.sub, String(t[0].email || '').toLowerCase()].filter(Boolean) }
      } else {
        const s = await rows(deps, `application_secrets?select=login_disabled&application_id=eq.${p.sub}&limit=1`)
        if (s === null) return reply({ error: 'Could not verify the session' }, 503)
        const st = await rows(deps, `students?select=id,student_id,email,status&application_id=eq.${p.sub}&limit=1`)
        if (st === null) return reply({ error: 'Could not verify the session' }, 503)
        if (String(st[0]?.status || '').toLowerCase() === 'graduated') return reply({ code: 'hub_closed', error: 'Live classes are closed for graduates' }, 403)
        const extra = st.length ? [st[0].id, st[0].student_id, String(st[0].email || '').toLowerCase()] : []
        if (s[0]?.login_disabled !== true) who = { role: 'student', id: p.sub, ids: [p.sub, ...extra.map(String)].filter(Boolean) }
      }
    }
  }
  if (!who) return reply({ code: 'unauthorized', error: 'Please sign in to join the class' }, 401)

  // The class must exist and still be running
  const sess = await rows(deps, `video_call_sessions?select=session_id,status,host_user_id&room_code=eq.${encodeURIComponent(room)}&order=created_at.desc&limit=1`)
  if (sess === null) return reply({ error: 'Could not check the class' }, 503)
  if (!sess.length || String(sess[0].status || '') === 'ended') return reply({ code: 'no_session', error: 'This class is not running' }, 404)

  // Remove a participant: admins, or the teacher who hosts this class
  if (body.action === 'remove') {
    const hostId = String(sess[0].host_user_id || '')
    if (!(who.role === 'admin' || (who.role === 'teacher' && !!hostId && who.ids.includes(hostId)))) {
      return reply({ code: 'forbidden', error: 'Only an admin or the instructor hosting this class can remove participants' }, 403)
    }
    const target = String(body.identity || '').trim()
    if (!IDENTITY_RE.test(target)) return reply({ error: 'identity is required' }, 400)
    if (who.ids.includes(target) || who.ids.includes(target.toLowerCase())) return reply({ error: 'You cannot remove yourself' }, 400)
    const disconnected = await removeFromRoom(deps, room, target)
    const at = new Date(now).toISOString()
    const sid = encodeURIComponent(String(sess[0].session_id || ''))
    await patchRows(deps, `video_call_participants?session_id=eq.${sid}&participant_user_id=eq.${encodeURIComponent(target)}&is_present=eq.true`, { is_present: false, left_at: at })
    let blocked = false
    if (body.block === true) {
      blocked = await patchRows(deps, `video_call_lobby?session_code=eq.${encodeURIComponent(room)}&user_id=eq.${encodeURIComponent(target)}`, { status: 'denied', decided_at: at })
    }
    return reply({ ok: true, disconnected, blocked })
  }

  // Students only after the host admitted them
  if (who.role === 'student') {
    const list = who.ids.filter((v) => !/[",()\\]/.test(v)).map((v) => `"${v}"`).join(',')
    const lobby = await rows(deps, `video_call_lobby?select=status&session_code=eq.${encodeURIComponent(room)}&user_id=in.(${encodeURIComponent(list)})&order=requested_at.desc&limit=1`)
    if (lobby === null) return reply({ error: 'Could not check the class' }, 503)
    if (!lobby.length || lobby[0].status !== 'admitted') return reply({ code: 'not_admitted', error: 'Wait until the host admits you' }, 403)
  }

  if (body.action === 'cameraOff') return cameraOffPictures(deps, room, String(sess[0].host_user_id || ''), body.identities)

  const asked = String(body.participantIdentity || '')
  const identity = who.ids.includes(asked) || who.ids.includes(asked.toLowerCase()) ? asked : who.id
  const name = String(body.participantName || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80) || who.role
  try {
    return reply({ token: await liveKitToken(deps, identity, name, room), identity })
  } catch (_e) {
    return reply({ error: 'Could not create the video token' }, 500)
  }
}
