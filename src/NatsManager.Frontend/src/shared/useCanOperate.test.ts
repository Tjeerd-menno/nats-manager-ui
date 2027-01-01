import { ROLES, type Role } from '../features/auth/roles'
import { app, operate } from '../model'

function canOperate(environmentId: string | null, roles: Role[], operatorEnvironmentIds?: string[] | null) {
  app.env = environmentId ?? ''
  app.user = { id: 'u1', username: 'user', displayName: 'User', roles, operatorEnvironmentIds }
  return operate()
}

it('denies operation when no environment is selected, even for administrators', () => {
  expect(canOperate(null, [ROLES.Administrator])).toBe(false);
});

it.each([ROLES.Administrator, ROLES.Operator])('allows %s to operate in any environment', role => {
  expect(canOperate('west', [role])).toBe(true);
});

it('allows a read-only user to operate in an environment they are scoped operator for', () => {
  expect(canOperate('west', [ROLES.ReadOnly], ['east', 'west'])).toBe(true);
});

it.each([
  ['another environment', ['east']],
  ['no environments', []],
  ['missing scopes', null],
])('denies a read-only user with operator scope for %s', (_, scopes) => {
  expect(canOperate('west', [ROLES.ReadOnly], scopes)).toBe(false);
});
