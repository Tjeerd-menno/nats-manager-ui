import { maskCredentials, maskCredentialsPrefix } from './maskCredentials';

describe('maskCredentialsPrefix', () => {
  it('masks escaped values and mixed-case keys at every preview boundary', () => {
    const input = JSON.stringify({ text: '🚀', 'API-key': 'sensitive "quoted" value', Authorization: 'x'.repeat(100) });
    const masked = '{"text":"🚀","API-key": "***REDACTED***","Authorization": "***REDACTED***"}';
    expect(maskCredentials(input)).toBe(masked);
    for (let limit = 0; limit <= masked.length + 1; limit += 1) {
      expect(maskCredentialsPrefix(input, limit)).toEqual({
        text: masked.slice(0, limit),
        truncated: limit < masked.length,
      });
    }
  });

  const cases: Array<{ name: string; input: string; maxLength: number }> = [
    { name: 'plain text without quotes shorter than max', input: 'hello world', maxLength: 20 },
    { name: 'plain text without quotes longer than max', input: 'hello world 123456789', maxLength: 8 },
    { name: 'json with sensitive keys inside prefix', input: '{"user":"alice","password":"secret","api_key":"abc","tail":"' + 'x'.repeat(200) + '"}', maxLength: 60 },
    { name: 'huge secret value that shrinks below maxLength after redaction', input: JSON.stringify({ password: 's'.repeat(500), ok: true }), maxLength: 80 },
    { name: 'empty secret value that expands beyond maxLength after redaction', input: '{"a":"1","token":""}', maxLength: 22 },
    { name: 'escaped quotes inside secret value crossing boundary', input: JSON.stringify({ id: 1, secret: 'abc\\"def\\"ghi'.repeat(20), tail: 'z'.repeat(100) }), maxLength: 40 },
    { name: 'sensitive key name not followed by colon string', input: 'prefix "password" without colon ' + 'y'.repeat(100), maxLength: 35 },
    { name: 'sensitive key starting right before boundary', input: '1234567890"token":"my-secret-value"trailing', maxLength: 14 },
    { name: 'sensitive key starting right at boundary', input: '1234567890"token":"my-secret-value"trailing', maxLength: 10 },
    { name: 'overlapping quote between rejected key and valid credential', input: '"password"token":"sensitive"' + 'x'.repeat(90), maxLength: 80 },
    { name: 'chained overlapping quotes ending in valid credential', input: '"secret"password"api_key":"top-secret"' + 'y'.repeat(120), maxLength: 80 },
    { name: 'multiple credentials across large payload', input: JSON.stringify({ authorization: 'Bearer 123', private_key: '-----BEGIN-----', credential: 'xyz', rest: 'r'.repeat(5000) }), maxLength: 120 },
  ];

  it.each(cases)('matches full maskCredentials + slice for $name', ({ input, maxLength }) => {
    const expectedFull = maskCredentials(input);
    const expected = {
      text: expectedFull.length > maxLength ? expectedFull.slice(0, maxLength) : expectedFull,
      truncated: expectedFull.length > maxLength,
    };

    expect(maskCredentialsPrefix(input, maxLength)).toEqual(expected);
    for (const cut of [1, maxLength, 96, 384]) {
      expect(maskCredentialsPrefix(input.slice(0, cut), maxLength, () => input)).toEqual(expected);
    }
  });
});
