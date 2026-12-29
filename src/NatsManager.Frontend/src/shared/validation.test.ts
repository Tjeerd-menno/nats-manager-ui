import {
  validateInteger,
  validateNatsName,
  validateNatsSubject,
  validateNonNegativeInteger,
  validateObjectName,
  validateOptionalNatsSubject,
  validatePassword,
  validateUnlimitedInteger,
} from './validation';

describe('validation utilities', () => {
  it('validates NATS resource names', () => {
    expect(validateNatsName('orders.prod_1', 'Name')).toBeNull();
    expect(validateNatsName('orders prod', 'Name')).toBe('Name can only contain letters, numbers, dots, hyphens, and underscores');
  });

  it('validates NATS subjects', () => {
    expect(validateNatsSubject('orders.*')).toBeNull();
    expect(validateNatsSubject('orders with spaces')).toBe('Subject must not contain whitespace');
  });

  it('validates bounded and unlimited integers', () => {
    expect(validateInteger(3, 'Replicas', 1, 5)).toBeNull();
    expect(validateInteger(6, 'Replicas', 1, 5)).toBe('Replicas must be at most 5');
    expect(validateUnlimitedInteger(-1, 'Max Bytes', 1)).toBeNull();
    expect(validateUnlimitedInteger(0, 'Max Bytes', 1)).toBe('Max Bytes must be -1 or at least 1');
  });

  it('validates object names', () => {
    expect(validateObjectName('my-object.txt')).toBeNull();
    expect(validateObjectName('.')).toBe('Object name contains invalid path characters');
    expect(validateObjectName('path/to/object.txt')).toBe('Object name contains invalid path characters');
    expect(validateObjectName('../secret')).toBe('Object name contains invalid path characters');
  });

  it('distinguishes blank names, optional subjects and invalid subject characters', () => {
    expect(validateNatsName('  ', 'Stream')).toBe('Stream is required');
    expect(validateNatsName('abc', 'Stream', 3)).toBeNull();
    expect(validateNatsName('abcd', 'Stream', 3)).toBe('Stream must be 3 characters or fewer');
    expect(validateNatsSubject('  ')).toBe('Subject is required');
    expect(validateOptionalNatsSubject('  ')).toBeNull();
    expect(validateOptionalNatsSubject('orders/created', 'Filter')).toMatch(/^Filter can only contain/);
  });

  it.each([validateInteger, validateUnlimitedInteger])('checks integer inputs and inclusive bounds (case %#)', validate => {
    expect(validate('', 'Limit', 1, 5)).toBe('Limit is required');
    expect(validate('1.5', 'Limit', 1, 5)).toBe('Limit must be a whole number');
    expect(validate('1', 'Limit', 1, 5)).toBeNull();
    expect(validate('5', 'Limit', 1, 5)).toBeNull();
    expect(validate('6', 'Limit', 1, 5)).toBe('Limit must be at most 5');
  });

  it('only accepts the unlimited sentinel for limits that allow it', () => {
    expect(validateNonNegativeInteger(-1, 'Age')).toBe('Age must be at least 0');
    expect(validateNonNegativeInteger(0, 'Age')).toBeNull();
    expect(validateUnlimitedInteger('-1', 'Age', 0, 3600)).toBeNull();
  });

  it('enforces the object name length after trimming', () => {
    expect(validateObjectName('  ')).toBe('Object name is required');
    expect(validateObjectName('x'.repeat(512) + ' ')).toBeNull();
    expect(validateObjectName('x'.repeat(513))).toBe('Object name must be 512 characters or fewer');
  });

  it.each([
    ['', 'is required'],
    ['a'.repeat(257), 'must be 256 characters or fewer'],
    ['abcdefghi12!', 'must contain at least one uppercase letter'],
    ['ABCDEFGHI12!', 'must contain at least one lowercase letter'],
    ['Abcdefghijk!', 'must contain at least one digit'],
    ['Abcdefghijk1', 'must contain at least one non-alphanumeric character'],
  ])('explains each password policy violation (case %#)', (value, reason) => {
    expect(validatePassword(value)).toBe(`Password ${reason}`);
  });

  it('validates password policy', () => {
    expect(validatePassword('ValidPass123!')).toBeNull();
    expect(validatePassword('short')).toBe('Password must be at least 12 characters long');
  });
});
