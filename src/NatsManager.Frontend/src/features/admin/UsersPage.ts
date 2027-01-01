import { app, d, enc, fail, get, openDialog, save, type H } from '../../model'
import { btn, check, choice, field, listing, modal, pending, table, title } from '../../controls'
import { apiClient } from '../../api/client'
import { formatDateTime } from '../../shared/formatting'
import { validatePassword } from '../../shared/validation'
import type { Role, User, UserRole } from './types'
const url = '/access-control/users'
function editor(h: H, users: User[]) {
  const v = d()
  if (app.dialog === 'Create User')
    return modal(
      h,
      [
        field(h, 'username', 'Username'),
        field(h, 'displayName', 'Display Name'),
        field(h, 'password', 'Password', '', 'password'),
      ],
      'Create',
      () => {
        if (!v.username?.trim() || v.username.length > 100 || !v.displayName?.trim() || v.displayName.length > 200)
          return fail('Enter a username up to 100 characters and a display name up to 200 characters.')
        const error = validatePassword(v.password ?? '')
        if (error) return fail(error)
        void save(
          () => apiClient.post(url, { username: v.username, displayName: v.displayName, password: v.password }),
          'User created',
        )
      },
    )
  const u = users.find((user) => user.id === v.userId)
  if (!u) return null
  const path = url + '/' + enc(u.id)
  if (app.dialog === 'Deactivate user')
    return modal(h, [h.p.children('Deactivate ', u.username, ' across all environments?')], 'Deactivate', () =>
      save(() => apiClient.delete(path), 'User deactivated'),
    )
  const roles = get<Role[]>('/access-control/roles'),
    assignments = get<UserRole[]>(path + '/roles')
  const environments = app.environments
  const role = roles.data?.find((r) => r.id === v.role)
  const global = v.scope === 'global',
    scope = global ? undefined : v.scope
  const selected = assignments.data?.find((a) => a.assignmentId === v.revoke)
  const label = (id: string | null) => (id ? (environments.find((e) => e.id === id)?.name ?? id) : 'Global')
  if (selected)
    return modal(
      h,
      [h.p.children('Revoke ', selected.roleName, ' from ', u.username, ' · ', label(selected.environmentId), '?')],
      'Revoke',
      () => save(() => apiClient.delete(path + '/roles/' + enc(selected.assignmentId)), 'Access revoked'),
    )
  const duplicate = assignments.data?.some((a) => a.roleId === v.role && (a.environmentId ?? 'global') === v.scope)
  return modal(
    h,
    [
      assignments.data
        ? table(
            h,
            ['Role', 'Scope', 'Assigned', ''],
            assignments.data.map((a) => [
              a.roleName,
              label(a.environmentId),
              formatDateTime(a.assignedAt),
              btn(h, 'Revoke', () => (v.revoke = a.assignmentId)),
            ]),
            'No roles assigned',
          )
        : pending(h, assignments),
      roles.data
        ? choice(
            h,
            'role',
            'Role',
            [['', 'Choose a role'], ...roles.data.map((r) => [r.id, r.name] as [string, string])],
            () => {
              v.confirmed = ''
            },
          )
        : pending(h, roles),
      choice(
        h,
        'scope',
        'Assignment scope',
        [
          ['', 'Choose a scope'],
          ['global', 'Global (all environments)'],
          ...environments.map((e) => [e.id, e.name] as [string, string]),
        ],
        () => {
          v.confirmed = ''
        },
      ),
      global && role
        ? check(h, 'confirmed', 'Assign ' + role.name + ' to ' + u.username + ' across all environments')
        : null,
      duplicate ? h.p.children('Role already assigned') : null,
    ],
    'Assign role',
    () => save(() => apiClient.post(path + '/roles', { roleId: v.role, environmentId: scope }), 'Role assigned'),
    !u.isActive || !assignments.data || !role || !v.scope || duplicate || (global && v.confirmed !== 'true'),
  )
}
export default function users(h: H) {
  const res = get<User[]>(url)
  return h.div.children(
    title(
      h,
      'Users',
      btn(h, 'Create User', () => openDialog('Create User'), true),
    ),
    listing(
      h,
      'users',
      res.data
        ? table(
            h,
            ['Username', 'Display name', 'Status', 'Created', 'Last login', 'Access'],
            res.data
              .filter((u) => (u.username + ' ' + u.displayName).toLowerCase().includes(app.search.toLowerCase()))
              .map((u) => [
                u.username,
                u.displayName,
                u.isActive ? 'Active' : 'Inactive',
                formatDateTime(u.createdAt),
                formatDateTime(u.lastLoginAt),
                h.div.class('tools').children(
                  btn(h, 'Manage roles', () => openDialog('Manage roles for ' + u.username, { userId: u.id })),
                  u.isActive ? btn(h, 'Deactivate', () => openDialog('Deactivate user', { userId: u.id })) : null,
                ),
              ]),
          )
        : pending(h, res),
    ),
    editor(h, res.data ?? []),
  )
}
