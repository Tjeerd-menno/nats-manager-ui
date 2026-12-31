import { createElement, type ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { AuthContext, type AuthContextValue } from '../features/auth/AuthContext';
import { ROLES, type Role } from '../features/auth/roles';
import { useCanOperate } from './useCanOperate';

function canOperate(environmentId: string | null, roles: Role[], operatorEnvironmentIds?: string[] | null) {
  const auth: AuthContextValue = {
    user: { id: 'u1', username: 'user', displayName: 'User', roles, operatorEnvironmentIds },
    authConfig: { oidcEnabled: false, oidcLoginPath: '' },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    loginWithOidc: vi.fn(),
    logout: vi.fn(),
    hasRole: role => roles.includes(role),
  };
  const wrapper = ({ children }: { children: ReactNode }) => createElement(AuthContext.Provider, { value: auth }, children);
  return renderHook(() => useCanOperate(environmentId), { wrapper }).result.current;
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
