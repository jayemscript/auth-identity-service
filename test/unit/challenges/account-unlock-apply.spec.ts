import { ConflictException } from '@nestjs/common';
import { AccountUnlockApplyService } from '../../../src/modules/challenges/services/account-unlock-apply.service';

describe('AccountUnlockApplyService', () => {
  const lockedUntil = new Date('2026-12-06T08:01:00.000Z');
  const claim = {
    appId: 'app-id',
    purpose: 'account-unlock',
    userId: 'user-id',
    recipientEmail: 'user@example.test',
    credentialVersion: '2',
    target: 'lockout-id',
    data: {
      lockoutId: 'lockout-id',
      lockedUntil: lockedUntil.toISOString(),
    },
    decoy: false,
    expiresAt: Date.now() + 60_000,
  };

  it('clears only the lock bound to the action token and records the unlock source', async () => {
    const transactionManager = { query: jest.fn()
      .mockResolvedValueOnce([{
        id: 'user-id',
        email: 'user@example.test',
        credential_version: '2',
        lockout_id: 'lockout-id',
        locked_until: lockedUntil,
      }])
      .mockResolvedValueOnce([{
        id: 'lockout-id',
        unlocked_at: new Date('2026-12-06T08:00:00.000Z'),
      }]),
    };
    const dataSource = {
      transaction: jest.fn((operation: (manager: typeof transactionManager) => unknown) =>
        operation(transactionManager)),
    };
    const tokenClaim = { execute: jest.fn().mockReturnValue(claim) };
    const auditLog = { execute: jest.fn() };
    const service = new AccountUnlockApplyService(
      dataSource as never,
      tokenClaim as never,
      auditLog as never,
    );

    await expect(service.execute({
      appId: 'app-id',
      challengeId: 'otp_challenge-id',
      actionToken: 'action-token',
    })).resolves.toMatchObject({
      userId: 'user-id',
      appId: 'app-id',
      lockedUntil,
      unlockedAt: new Date('2026-12-06T08:00:00.000Z'),
    });
    expect(transactionManager.query).toHaveBeenCalledTimes(2);
    expect(auditLog.execute).toHaveBeenCalledWith(transactionManager, expect.objectContaining({
      action: 'user.account_lockout.unlocked',
      changes: { lockoutId: 'lockout-id', source: 'challenge' },
    }));
  });

  it('rejects a stale lock without updating it or writing an audit record', async () => {
    const transactionManager = { query: jest.fn().mockResolvedValue([]) };
    const dataSource = {
      transaction: jest.fn((operation: (manager: typeof transactionManager) => unknown) =>
        operation(transactionManager)),
    };
    const tokenClaim = { execute: jest.fn().mockReturnValue(claim) };
    const auditLog = { execute: jest.fn() };
    const service = new AccountUnlockApplyService(
      dataSource as never,
      tokenClaim as never,
      auditLog as never,
    );

    await expect(service.execute({
      appId: 'app-id',
      challengeId: 'otp_stale-challenge',
      actionToken: 'action-token',
    })).rejects.toBeInstanceOf(ConflictException);
    expect(transactionManager.query).toHaveBeenCalledTimes(1);
    expect(auditLog.execute).not.toHaveBeenCalled();
  });
});
