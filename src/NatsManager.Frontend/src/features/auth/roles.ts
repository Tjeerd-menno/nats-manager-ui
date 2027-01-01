// Mirrors Role.PredefinedNames in src/NatsManager.Domain/Modules/Auth/Role.cs.
export const ROLES = {
  Administrator: 'Administrator',
  Operator: 'Operator',
  Auditor: 'Auditor',
  ReadOnly: 'ReadOnly',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];
