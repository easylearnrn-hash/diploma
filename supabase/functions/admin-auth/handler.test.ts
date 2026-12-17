// deno test supabase/functions/admin-auth/handler.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { ACTION_PERMS, DEFAULT_PASSWORD_RE, escalationReason, hasPerm, randomStudentPassword } from './handler.ts'

const PRIMARY = { id: 'p', is_primary: true, permissions: {} }
const STAFF = { id: 's', is_primary: false, permissions: { manage_users: true, view_applications: true } }
const LIMITED = { id: 'l', is_primary: false, permissions: { view_applications: true } }

Deno.test('management actions need their permission on the server; the primary admin has all', () => {
  assert(hasPerm(STAFF, ...ACTION_PERMS['users-update']))
  assert(!hasPerm(LIMITED, ...ACTION_PERMS['users-update']))
  assert(!hasPerm(LIMITED, ...ACTION_PERMS['student-credentials-get']))
  assert(hasPerm(PRIMARY, 'anything'))
  assertEquals(ACTION_PERMS['rehash-passwords'], [])
})

Deno.test('no admin can take over or remove the primary account, or raise their own rights', () => {
  assert(escalationReason(STAFF, PRIMARY, { password_hash: 'x' }, 'users-update'))
  assert(escalationReason(STAFF, PRIMARY, {}, 'users-delete'))
  assert(escalationReason(STAFF, STAFF, { permissions: { manage_users: true, delete_students: true } }, 'users-update'))
  assert(escalationReason(STAFF, STAFF, { role: 'admin' }, 'users-update'))
  assert(escalationReason(STAFF, STAFF, {}, 'users-delete'))
  assert(escalationReason(STAFF, null, { role: 'super_admin' }, 'users-create'))
  assert(escalationReason(STAFF, null, { permissions: { delete_students: true } }, 'users-create'))
})

Deno.test('ordinary management stays possible', () => {
  assertEquals(escalationReason(STAFF, LIMITED, { permissions: { view_applications: true, manage_users: false } }, 'users-update'), null)
  assertEquals(escalationReason(STAFF, STAFF, { name: 'New name', password_hash: 'x', signature: 'sig' }, 'users-update'), null)
  // the edit form re-sends unchanged role/status/permissions with a profile change
  assertEquals(escalationReason(STAFF, { ...STAFF, role: 'Registrar', status: 'active' }, { name: 'N', role: 'Registrar', status: 'active', permissions: { view_applications: true, manage_users: true, delete_students: false } }, 'users-update'), null)
  assertEquals(escalationReason(STAFF, null, { permissions: { view_applications: true } }, 'users-create'), null)
  assertEquals(escalationReason(PRIMARY, PRIMARY, { permissions: { all: true } }, 'users-update'), null)
})

Deno.test('temporary student passwords are random and the old shared default is refused', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 200; i++) {
    const p = randomStudentPassword()
    assertEquals(p.length, 12)
    assert(/[A-Z].*[A-Z]/.test(p) && /[a-z].*[a-z]/.test(p) && /[2-9].*[2-9]/.test(p), p)
    assert(!/[IlO01]/.test(p), p)
    seen.add(p)
  }
  assertEquals(seen.size, 200)
  assert(DEFAULT_PASSWORD_RE.test('Welcome2026!') && DEFAULT_PASSWORD_RE.test('welcome2027!'))
  assert(!DEFAULT_PASSWORD_RE.test('Welcome2026!x'))
})
