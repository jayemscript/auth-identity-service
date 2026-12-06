import { MfaPasskeyService } from '../../../src/modules/mfa/mfa-passkey.service';

describe('MfaPasskeyService sign-in replay protection', () => {
  const service = new MfaPasskeyService({} as never, {} as never, {} as never, {} as never, {} as never);

  it('updates a passkey counter and consumes its ceremony in one transaction manager', async () => {
    const tx = { query: jest.fn() };
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('auth.mfa_passkey_ceremonies') ? [{ ceremony_id: 'ceremony-id' }] : [{ id: 'credential-row' }],
    ));

    await expect(service.consumeSignInCeremony(tx as never, {
      applicationId: 'app-id', userId: 'user-id', pendingId: 'pending-id',
      ceremonyId: 'ceremony-id', credentialId: 'credential-id', newCounter: 8,
    })).resolves.toBe(true);
    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('counter'),
      expect.anything(),
    );
    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('SET consumed_at = now()'),
      ['ceremony-id'],
    );
  });

  it('rejects a replayed or expired ceremony before updating the authenticator counter', async () => {
    const tx = { query: jest.fn().mockResolvedValue([]) };

    await expect(service.consumeSignInCeremony(tx as never, {
      applicationId: 'app-id', userId: 'user-id', pendingId: 'pending-id',
      ceremonyId: 'ceremony-id', credentialId: 'credential-id', newCounter: 8,
    })).resolves.toBe(false);
    expect(tx.query).toHaveBeenCalledTimes(1);
  });
});
