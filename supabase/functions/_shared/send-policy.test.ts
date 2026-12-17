// deno test supabase/functions/_shared/send-policy.test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { studentAddresses } from './send-policy.ts'

const APP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'

function deps(app: Record<string, unknown>, students: Record<string, unknown>[] = []) {
  const fetchFn: typeof fetch = async (input) => {
    const path = new URL(String(input)).pathname.replace('/rest/v1/', '')
    const body = path === 'applications' ? [app] : path === 'students' ? students : path === 'admin_users' ? [{ email: 'hrach@acnhs.am' }] : []
    return new Response(JSON.stringify(body), { status: 200 })
  }
  return { env: (n: string) => ({ SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'k' } as Record<string, string>)[n], fetchFn }
}

Deno.test('a self-submitted application cannot claim a campus or office mailbox', async () => {
  const set = await studentAddresses(deps({ email: 'admissions@acnhs.am', institutional_email: null, username: null, payload: { institutionalEmail: 'registrar@acnhs.am' } }), APP)
  assertEquals([...set!], [])
})

Deno.test('provisioned campus address and personal address are the student’s own; staff and office addresses never are', async () => {
  const set = await studentAddresses(deps(
    { email: 'Ani@Gmail.com', institutional_email: 'a.abovian@acnhs.am', username: 'a.abovian' },
    [{ email: 'hrach@acnhs.am', metadata: { institutional_email: 'registrar@acnhs.am', portal: { institutional_email: 'a.abovian@acnhs.am' } } }],
  ), APP)
  assertEquals([...set!].sort(), ['a.abovian@acnhs.am', 'ani@gmail.com'])
})
