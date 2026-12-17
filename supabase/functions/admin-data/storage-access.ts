// Private document storage through the admin-data gateway (phase 2C, DATA-LOCKDOWN-SETUP.md).
//
// The buckets with personal documents (application-documents, student-documents, email-attachments) are private: their public
// URLs no longer work. Pages get short-lived signed links instead. js/supabase-config.js sends the Storage requests below to
// /functions/v1/admin-data/__storage/<storage path> (same body and answer as the Storage API, so supabase-js keeps working):
//   POST   object/sign/<bucket>/<path>   { expiresIn }            one signed link
//   POST   object/sign/<bucket>          { paths, expiresIn }     several signed links
//   DELETE object/<bucket>               { prefixes }             remove files (admins only)
// Who may sign what:
//   admin      every file in these buckets
//   viewer     (read-only test account) every file
//   student    files their own records point to: their application (documents, photo), student record, submitted forms, e-mails
//   applicant  files their own application points to
//   teacher    none
// Uploads still go straight to Storage (the public form needs them); listing, reading, replacing and deleting with the public key
// are switched off by supabase/data-lockdown-phase2c.sql.

type Row = Record<string, unknown>
export interface StorageDeps { env: (n: string) => string | undefined; fetchFn: typeof fetch }

export const PRIVATE_BUCKETS = new Set(['application-documents', 'student-documents', 'email-attachments'])
const MAX_PATHS = 100
const MAX_EXPIRES = 3600
const ownCache = new Map<string, { at: number; text: string }>()
const OWN_CACHE_MS = 30_000

export type StorageRequest =
  | { kind: 'sign'; bucket: string; paths: string[]; batch: boolean; expiresIn: number }
  | { kind: 'remove'; bucket: string; paths: string[] }

const cleanPath = (p: unknown): string | null => {
  const s = typeof p === 'string' ? p.replace(/^\/+/, '') : ''
  if (!s || s.length > 600 || s.includes('..') || /[\u0000-\u001f]/.test(s)) return null
  return s
}

// Which Storage operation the page asked for; null when it is not one of the three above
export function parseStorageRequest(path: string, method: string, body: unknown): StorageRequest | null {
  const segs = path.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s) } catch (_e) { return s } })
  const b = body && typeof body === 'object' ? body as Row : {}
  const expiresIn = Math.max(30, Math.min(MAX_EXPIRES, Number(b.expiresIn) || 3600))
  if (method === 'POST' && segs[0] === 'object' && segs[1] === 'sign' && segs[2]) {
    if (segs.length === 3) {
      const paths = Array.isArray(b.paths) ? b.paths.map(cleanPath) : []
      if (!paths.length || paths.length > MAX_PATHS || paths.some((p) => p === null)) return null
      return { kind: 'sign', bucket: segs[2], paths: paths as string[], batch: true, expiresIn }
    }
    const one = cleanPath(segs.slice(3).join('/'))
    return one ? { kind: 'sign', bucket: segs[2], paths: [one], batch: false, expiresIn } : null
  }
  if (method === 'DELETE' && segs[0] === 'object' && segs[1] && segs.length === 2) {
    const paths = Array.isArray(b.prefixes) ? b.prefixes.map(cleanPath) : []
    if (!paths.length || paths.length > MAX_PATHS || paths.some((p) => p === null)) return null
    return { kind: 'remove', bucket: segs[1], paths: paths as string[] }
  }
  return null
}

async function rows(deps: StorageDeps, path: string): Promise<Row[] | null> {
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

// Everything the person's own records say (as text): a file is theirs when one of these records points to it
async function ownText(deps: StorageDeps, role: 'student' | 'applicant', subject: string, ownAddresses: () => Promise<Set<string> | null>, now: number): Promise<string | null> {
  const key = `${role}:${subject}`
  const hit = ownCache.get(key)
  if (hit && now - hit.at < OWN_CACHE_MS) return hit.text
  const app = await rows(deps, `applications?select=uploaded_documents,payload,credentials_screenshot&id=eq.${subject}&limit=1`)
  if (app === null) return null
  const parts: unknown[] = [app]
  if (role === 'student') {
    const st = await rows(deps, `students?select=id,student_id,metadata&application_id=eq.${subject}&limit=1`)
    if (st === null) return null
    parts.push(st)
    const ids = [subject, String(st[0]?.id || ''), String(st[0]?.student_id || '')].filter((v) => /^[A-Za-z0-9-]{3,60}$/.test(v))
    const forms = await rows(deps, `student_form_submissions?select=attachments&student_id=in.(${ids.join(',')})`)
    if (forms) parts.push(forms)
    const own = await ownAddresses()
    const list = own ? [...own].filter((a) => /^[^\s",()]+@[^\s",()]+$/.test(a)) : []
    if (list.length) {
      const inList = list.map((a) => `"${a}"`).join(',')
      const mail = await rows(deps, `email_history?select=attachments&or=(sender.in.(${encodeURIComponent(inList)}),recipient.in.(${encodeURIComponent(inList)}))&attachments=not.is.null&limit=1000`)
      if (mail) parts.push(mail)
    }
  }
  const text = JSON.stringify(parts)
  ownCache.set(key, { at: now, text })
  return text
}

export function pointsTo(text: string, bucket: string, path: string): boolean {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return [path, encoded, encodeURI(path)].some((p) => text.includes(`${bucket}/${p}`)) ||
    // some records keep only the storage path, e.g. { path: "<path>" } or { storage_path: "<path>" }
    text.includes(JSON.stringify(path))
}

export function clearStorageCache(): void { ownCache.clear() }

// null: could not verify (503). Otherwise the Response to send.
export async function storageAccess(
  path: string, method: string, rawBody: ArrayBuffer | undefined,
  role: 'admin' | 'student' | 'viewer' | 'teacher' | 'applicant', subject: string,
  deps: StorageDeps, now: number, cors: Record<string, string>, ownAddresses: () => Promise<Set<string> | null>,
): Promise<Response | null> {
  const fail = (status: number, code: string, message: string) =>
    new Response(JSON.stringify({ statusCode: String(status), error: code, message }), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
  let body: unknown = null
  try { body = rawBody && rawBody.byteLength ? JSON.parse(new TextDecoder().decode(rawBody)) : null } catch (_e) { return fail(400, 'bad_request', 'Invalid JSON body') }
  const r = parseStorageRequest(path, method, body)
  if (!r) return fail(403, 'forbidden', 'This storage request is not available')
  if (!PRIVATE_BUCKETS.has(r.bucket)) return fail(403, 'forbidden', 'This bucket is not available through the gateway')
  if (r.kind === 'remove' && role !== 'admin') return fail(403, 'forbidden', 'Only the office can remove documents')
  if (role === 'teacher') return fail(403, 'forbidden', 'Not allowed')
  if (role === 'student' || role === 'applicant') {
    const text = await ownText(deps, role, subject, ownAddresses, now)
    if (text === null) return null
    const foreign = r.paths.filter((p) => !pointsTo(text, r.bucket, p))
    if (foreign.length) return fail(403, 'forbidden', 'You can only open your own documents')
  }

  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return fail(503, 'not_configured', 'Storage access is not configured')
  const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/')
  let target = ''
  let payload: Row = {}
  if (r.kind === 'remove') { target = `object/${encodeURIComponent(r.bucket)}`; payload = { prefixes: r.paths } }
  else if (r.batch) { target = `object/sign/${encodeURIComponent(r.bucket)}`; payload = { paths: r.paths, expiresIn: r.expiresIn } }
  else { target = `object/sign/${encodeURIComponent(r.bucket)}/${enc(r.paths[0])}`; payload = { expiresIn: r.expiresIn } }
  let upstream: Response
  try {
    upstream = await deps.fetchFn(`${url}/storage/v1/${target}`, {
      method: r.kind === 'remove' ? 'DELETE' : 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: new TextEncoder().encode(JSON.stringify(payload)),
    })
  } catch (_e) {
    return fail(502, 'upstream_unreachable', 'Could not reach storage')
  }
  return new Response(upstream.body, { status: upstream.status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
}
