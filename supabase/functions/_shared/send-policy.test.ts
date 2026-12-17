// deno test supabase/functions/_shared/send-policy.test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { studentAddresses } from './send-policy.ts'

const APP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'

function deps(app: Record<string, unknown>) {
  const fetchFn: typeof fetch = async (input) => {
    const path = new URL(String(input)).pathname.replace('/rest/v1/', '')
    const body = path === 'applications' ? [app] : path === 'admin_users' ? [{ email: 'hrach@acnhs.am' }] : []
    return new Response(JSON.stringify(body), { status: 200 })
  }
  return { env: (n: string) => ({ SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'k' } as Record<string, string>)[n], fetchFn }
}

Deno.test('a self-submitted application owns no mailbox: not a campus, office or personal one', async () => {
  const set = await studentAddresses(deps({ status: 'SUBMITTED', email: 'victim@gmail.com', institutional_email: null, username: 'n.avetisyan' }), APP)
  assertEquals([...set!], [])
  const office = await studentAddresses(deps({ status: 'SUBMITTED', email: 'admissions@acnhs.am', username: 'registrar' }), APP)
  assertEquals([...office!], [])
})

Deno.test('an enrolled student owns the provisioned campus address and their personal address; staff and office addresses never', async () => {
  const set = await studentAddresses(deps({ status: 'ENROLLED', email: 'Ani@Gmail.com', institutional_email: 'a.abovian@acnhs.am', username: 'a.abovian' }), APP)
  assertEquals([...set!].sort(), ['a.abovian@acnhs.am', 'ani@gmail.com'])
  const staff = await studentAddresses(deps({ status: 'ENROLLED', institutional_email: 'hrach@acnhs.am', username: 'registrar' }), APP)
  assertEquals([...staff!], [])
})

Deno.test('an applicant under review reads their personal mailbox but has no campus address yet', async () => {
  const set = await studentAddresses(deps({ status: 'UNDER REVIEW', email: 'me@mail.com', username: 'me.1234' }), APP)
  assertEquals([...set!], ['me@mail.com'])
})
