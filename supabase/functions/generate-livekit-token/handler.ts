// LiveKit access tokens for the ACNHS video classes (Videocall.html, videocall-student.html).
//
// Used to hand a 4-hour token for any room and any identity to anyone on the internet. Now:
//   - the caller must be signed in: an active admin (x-admin-token) or a teacher / student (x-portal-token)
//   - the room must be an existing class that has not ended (video_call_sessions.room_code)
//   - a student must have been admitted from the lobby (video_call_lobby: session_code, user_id = one of their ids, status admitted)
//   - the identity in the token is one of the signed-in person's own ids (the one the page uses when it is theirs), never someone else's

import { AccessToken } from 'npm:livekit-server-sdk@2'
import { verifyAdminToken } from '../_shared/admin-token.ts'
import { verifyPortalToken } from '../_shared/send-policy.ts'

type Row = Record<string, unknown>
export interface Deps { env: (n: string) => string | undefined; fetchFn: typeof fetch; now?: () => number; sign?: (identity: string, name: string, room: string) => Promise<string> }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROOM_RE = /^[A-Za-z0-9_-]{3,64}$/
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
        const st = await rows(deps, `students?select=id,student_id,email&application_id=eq.${p.sub}&limit=1`)
        if (st === null) return reply({ error: 'Could not verify the session' }, 503)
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

  // Students only after the host admitted them
  if (who.role === 'student') {
    const list = who.ids.filter((v) => !/[",()\\]/.test(v)).map((v) => `"${v}"`).join(',')
    const lobby = await rows(deps, `video_call_lobby?select=status&session_code=eq.${encodeURIComponent(room)}&user_id=in.(${encodeURIComponent(list)})&order=requested_at.desc&limit=1`)
    if (lobby === null) return reply({ error: 'Could not check the class' }, 503)
    if (!lobby.length || lobby[0].status !== 'admitted') return reply({ code: 'not_admitted', error: 'Wait until the host admits you' }, 403)
  }

  const asked = String(body.participantIdentity || '')
  const identity = who.ids.includes(asked) || who.ids.includes(asked.toLowerCase()) ? asked : who.id
  const name = String(body.participantName || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80) || who.role
  try {
    return reply({ token: await liveKitToken(deps, identity, name, room), identity })
  } catch (_e) {
    return reply({ error: 'Could not create the video token' }, 500)
  }
}
