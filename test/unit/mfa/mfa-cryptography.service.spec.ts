import { ServiceUnavailableException } from '@nestjs/common';
import { createOTP } from '@better-auth/utils/otp';
import { isFreshTotpStep, matchesDeviceBinding, MfaCryptographyService } from '../../../src/modules/mfa/mfa-cryptography.service';

describe('MfaCryptographyService', () => {
  const service = new MfaCryptographyService();
  const previousKey = process.env.MFA_TOTP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.MFA_TOTP_ENCRYPTION_KEY = 'a'.repeat(64);
  });

  afterAll(() => {
    if (previousKey === undefined) delete process.env.MFA_TOTP_ENCRYPTION_KEY;
    else process.env.MFA_TOTP_ENCRYPTION_KEY = previousKey;
  });

  it('encrypts and decrypts TOTP secrets with authenticated encryption', () => {
    const secret = service.generateTotpSecret();
    const encrypted = service.encryptSecret(secret);

    expect(encrypted).not.toEqual(secret);
    expect(service.decryptSecret(encrypted)).toEqual(secret);
  });

  it('rejects a modified encrypted TOTP secret', () => {
    const encrypted = service.encryptSecret(Buffer.from('authenticator-secret'));
    encrypted[encrypted.length - 1] ^= 1;

    expect(() => service.decryptSecret(encrypted)).toThrow(ServiceUnavailableException);
  });

  it('matches only a six-digit TOTP within the allowed one-step clock window', async () => {
    const secret = Buffer.from('unit-test-totp-secret');
    const step = 2_000_000;
    const otp = createOTP(secret, { digits: 6, period: 30 });
    const code = await otp.hotp(step);
    const now = (step * 30 + 5) * 1_000;

    await expect(service.matchingTotpStep(secret, code, now)).resolves.toBe(step);
    await expect(service.matchingTotpStep(secret, 'not-a-code', now)).resolves.toBeUndefined();
    await expect(service.matchingTotpStep(secret, code, (step + 3) * 30_000)).resolves.toBeUndefined();
  });

  it('rejects a TOTP step that was already accepted', () => {
    expect(isFreshTotpStep(1_000, 999)).toBe(true);
    expect(isFreshTotpStep(1_000, 1_000)).toBe(false);
    expect(isFreshTotpStep(999, 1_000)).toBe(false);
  });

  it('binds a continuation to the same device digest', () => {
    const expected = Buffer.from('device-digest');
    expect(matchesDeviceBinding(Buffer.from('device-digest'), expected)).toBe(true);
    expect(matchesDeviceBinding(Buffer.from('other-device'), expected)).toBe(false);
    expect(matchesDeviceBinding(Buffer.from('short'), expected)).toBe(false);
  });

  it('builds an OTP URI and a ten-code one-time recovery set', () => {
    const secret = service.generateTotpSecret();
    const uri = service.totpUri(secret, 'merchant', 'alex@example.test');
    const backup = service.createBackupCodes();

    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(backup.codes).toHaveLength(10);
    expect(new Set(backup.codes).size).toBe(10);
    expect(backup.digests).toHaveLength(10);
    expect(backup.digests[0]).not.toEqual(Buffer.from(backup.codes[0]));
  });

  it('derives purpose-separated digests and generates six-digit phone codes', () => {
    expect(service.digest('same-proof', 'pending')).not.toEqual(service.digest('same-proof', 'backup'));
    expect(service.generateOtpCode()).toMatch(/^\d{6}$/);
  });

  it('fails closed when the encryption key is missing or malformed', () => {
    process.env.MFA_TOTP_ENCRYPTION_KEY = 'short';

    expect(() => service.encryptSecret(Buffer.from('secret'))).toThrow(ServiceUnavailableException);
    expect(() => service.digest('proof', 'pending')).toThrow(ServiceUnavailableException);
  });
});
