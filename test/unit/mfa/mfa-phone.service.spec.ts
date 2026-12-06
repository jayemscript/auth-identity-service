import { MfaCryptographyService } from '../../../src/modules/mfa/mfa-cryptography.service';
import { MfaPhoneService } from '../../../src/modules/mfa/mfa-phone.service';

describe('MfaPhoneService proof verification', () => {
  const crypto = new MfaCryptographyService();
  const service = new MfaPhoneService({} as never, crypto, {} as never, {} as never);
  const appId = 'app-id';
  const userId = 'user-id';
  const pendingId = 'pending-id';
  const challengeId = 'challenge-id';
  const phoneNumber = '+15550123456';
  const code = '023456';

  beforeEach(() => {
    process.env.MFA_TOTP_ENCRYPTION_KEY = 'b'.repeat(64);
  });

  it('consumes a valid SMS MFA challenge once for its pending account', async () => {
    const tx = { query: jest.fn() };
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('auth.mfa_phone_challenges')
        ? [{ id: 'row-id', phone_number: phoneNumber,
            code_digest: crypto.digest(code, `mfa-phone-signin:${pendingId}:${phoneNumber}`),
            attempt_count: 0, expires_at: new Date(Date.now() + 60_000), consumed_at: null }]
        : sql.includes('auth.mfa_factors') ? [{ value: 1 }] : [],
    ));

    await expect(service.verifySignInCode(tx as never, {
      applicationId: appId, userId, pendingId, challengeId, code,
    })).resolves.toBe(true);
    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('SET consumed_at = now()'),
      ['row-id'],
    );
  });

  it('increments the challenge attempt budget when the code is wrong', async () => {
    const tx = { query: jest.fn() };
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('auth.mfa_phone_challenges')
        ? [{ id: 'row-id', phone_number: phoneNumber,
            code_digest: crypto.digest(code, `mfa-phone-signin:${pendingId}:${phoneNumber}`),
            attempt_count: 2, expires_at: new Date(Date.now() + 60_000), consumed_at: null }]
        : sql.includes('auth.mfa_factors') ? [{ value: 1 }] : [],
    ));

    await expect(service.verifySignInCode(tx as never, {
      applicationId: appId, userId, pendingId, challengeId, code: '999999',
    })).resolves.toBe(false);
    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('SET attempt_count = $2'),
      ['row-id', 3],
    );
  });
});
