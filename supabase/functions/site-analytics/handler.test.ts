// deno test --allow-net=jsr.io supabase/functions/site-analytics/handler.test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { deviceOf, handle, pageOf, sourceOf } from './handler.ts'
import { signAdminToken } from '../_shared/admin-token.ts'

const SECRET = 'x'.repeat(40), ADMIN = '11111111-1111-4111-8111-111111111111'
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1'

function setup(active = true) {
  const calls: { url: string; body: Record<string, unknown> }[] = []
  const fetchFn = ((url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} })
    const data = url.includes('site_visit_salt') ? 'salt' : url.includes('admin_users') ? (active ? [{ id: ADMIN }] : []) : url.includes('site_report') ? { ok: 1 } : null
    return Promise.resolve(new Response(JSON.stringify(data), { status: 200 }))
  }) as unknown as typeof fetch
  const env = (n: string) => ({ SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'k', ADMIN_TOKEN_SECRET: SECRET } as Record<string, string>)[n]
  return { calls, deps: { env, fetchFn } }
}
const visit = (body: unknown, h: Record<string, string> = {}) => new Request('https://f/site-analytics', { method: 'POST', body: JSON.stringify(body), headers: { Origin: 'https://www.acnhs.am', 'User-Agent': UA, 'x-forwarded-for': '1.2.3.4', ...h } })
const added = (calls: { url: string; body: Record<string, unknown> }[]) => calls.filter((c) => c.url.includes('site_visit_add')).map((c) => c.body)

Deno.test('pages lose their query and extension; anything else is refused', () => {
  assertEquals(['/', '/index.html', '/verify-transcript.html?code=SECRET', '/verify', '/notes/A%20B.html#x'].map(pageOf), ['/', '/', '/verify', '/verify', '/notes/A B'])
  assertEquals(['', 'about', '/<script>', 'https://x', '/%zz', null].map(pageOf), [null, null, null, null, null, null])
})

Deno.test('sources: known names, other hosts, own pages', () => {
  assertEquals(['www.google.com', 'google.am', 'l.instagram.com', 't.me', 'direct', 'www.acnhs.am', 'news.example.org', '<b>', ''].map(sourceOf),
    ['google', 'google', 'instagram', 'telegram', 'direct', null, 'news.example.org', null, null])
  assertEquals([UA, 'Mozilla/5.0 (iPad)', 'Mozilla/5.0 (Linux; Android 14) Safari', 'Mozilla/5.0 (Macintosh)'].map(deviceOf), ['phone', 'tablet', 'tablet', 'computer'])
})

Deno.test('a view is stored without the IP address; other sites and robots are ignored', async () => {
  const { calls, deps } = setup()
  assertEquals((await handle(visit({ page: '/about.html', from: 'www.google.com', zone: 'Asia/Yerevan' }), deps)).status, 204)
  const [row] = added(calls)
  assertEquals({ ...row, p_visitor: String(row.p_visitor).length }, { p_visitor: 16, p_kind: 'view', p_page: '/about', p_detail: null, p_source: 'google', p_country: 'AM', p_device: 'phone' })
  assertEquals(JSON.stringify(calls).includes('1.2.3.4'), false)
  assertEquals((await handle(visit({ page: '/' }, { Origin: 'https://evil.example' }), deps)).status, 403)
  await handle(visit({ page: '/' }, { 'User-Agent': 'Googlebot/2.1' }), deps)
  assertEquals((await handle(visit({ page: '/', contact: 'fax' }), deps)).status, 400)
  assertEquals(added(calls).length, 1)
})

Deno.test('the report needs an active admin and a valid period', async () => {
  const get = async (q: string, deps: Parameters<typeof handle>[1], token?: string) => (await handle(new Request('https://f/site-analytics?' + q, { headers: token ? { 'x-admin-token': token } : {} }), deps)).status
  const token = await signAdminToken(SECRET, { id: ADMIN, email: 'a@b.c', role: 'admin' })
  const ok = 'from=2026-12-01&to=2026-12-07'
  assertEquals([await get(ok, setup().deps), await get(ok, setup(false).deps, token), await get(ok, setup().deps, token), await get('from=2026-12-07&to=2026-12-01', setup().deps, token)], [401, 401, 200, 400])
})
