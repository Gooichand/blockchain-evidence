// Unit tests for the RFC 6238 TOTP helper (lib/totp.js).
const { base32Encode, base32Decode, totpToken, totpVerify, totpMatchStep, generateTotpSecret } = require('../lib/totp');

describe('base32 codec', () => {
  test('round-trips arbitrary bytes', () => {
    const buf = Buffer.from('hello evidence chain');
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
  });

  test('decodes case-insensitively and ignores padding/whitespace', () => {
    const enc = base32Encode(Buffer.from('abc'));
    expect(base32Decode(enc.toLowerCase() + '==').equals(Buffer.from('abc'))).toBe(true);
  });
});

describe('generateTotpSecret', () => {
  test('produces 160-bit base32 secrets that decode back to 20 bytes', () => {
    const secret = generateTotpSecret();
    expect(/^[A-Z2-7]+$/.test(secret)).toBe(true);
    expect(base32Decode(secret).length).toBe(20);
  });

  test('secrets are unique', () => {
    expect(generateTotpSecret()).not.toBe(generateTotpSecret());
  });
});

describe('totpToken / totpVerify / totpMatchStep', () => {
  const secret = generateTotpSecret();

  test('current-step token verifies and matches the current step', () => {
    const token = totpToken(secret);
    const expectedStep = Math.floor(Date.now() / 1000 / 30);
    expect(totpVerify(secret, token)).toBe(true);
    expect(totpMatchStep(secret, token)).toBe(expectedStep);
  });

  test('adjacent steps verify within the default window of 1', () => {
    expect(totpVerify(secret, totpToken(secret, -1))).toBe(true);
    expect(totpVerify(secret, totpToken(secret, 1))).toBe(true);
    expect(totpMatchStep(secret, totpToken(secret, -1))).toBe(Math.floor(Date.now() / 1000 / 30) - 1);
  });

  test('tokens outside the window do not verify', () => {
    expect(totpVerify(secret, totpToken(secret, -2))).toBe(false);
    expect(totpVerify(secret, totpToken(secret, 2))).toBe(false);
    expect(totpVerify(secret, totpToken(secret, -1), 0)).toBe(false);
  });

  test('rejects malformed tokens', () => {
    expect(totpVerify(secret, '12345')).toBe(false);
    expect(totpVerify(secret, '1234567')).toBe(false);
    expect(totpVerify(secret, 'abcdef')).toBe(false);
    expect(totpVerify(secret, '')).toBe(false);
    expect(totpVerify(secret, null)).toBe(false);
    expect(totpMatchStep(secret, 'not-a-code')).toBeNull();
  });

  test('rejects a token from a different secret', () => {
    const other = generateTotpSecret();
    expect(totpVerify(secret, totpToken(other))).toBe(false);
  });

  test('tokens are zero-padded 6-digit strings', () => {
    expect(/^\d{6}$/.test(totpToken(secret))).toBe(true);
  });
});
