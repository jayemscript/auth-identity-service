import { ConflictException } from '@nestjs/common';
import { ChallengeIssueService } from '../../../src/modules/challenges/services/challenge-issue.service';

describe('S02 challenge issuance functions', () => {
  const dataSource = { query: jest.fn() };
  const otpRepository = { replace: jest.fn(), invalidate: jest.fn() };
  const store = { issueToken: jest.fn(), invalidate: jest.fn() };
  const rateLimits = { consume: jest.fn().mockResolvedValue({ allowed: true }) };
  const devices = { deviceDigest: jest.fn().mockReturnValue('device-digest') };
  const crypto = {
    digest: jest.fn((value: string) => `digest:${value}`),
    newChallengeId: jest.fn((method: string) => `${method}_challenge-id`),
    newProof: jest.fn((method: string) => method === 'otp' ? '123456' : 'opaque-proof-token'),
  };
  let service: ChallengeIssueService;

  beforeEach(() => {
    jest.clearAllMocks();
    rateLimits.consume.mockResolvedValue({ allowed: true });
    dataSource.query.mockResolvedValue([{
      user_id: 'user-a', email: 'sam@example.com', credential_version: '4',
      email_verified_at: new Date('2026-01-01T00:00:00.000Z'),
    }]);
    service = new ChallengeIssueService(
      dataSource as never,
      otpRepository as never,
      crypto as never,
      store as never,
      rateLimits as never,
      devices as never,
    );
  });

  it('issues OTP and token proofs under one normalized app-and-email throttle key', async () => {
    const otp = await service.execute({
      purpose: 'passwordless-login', appId: 'app-a', appSlug: 'merchant',
      body: { email: 'Sam@Example.com', method: 'otp', deviceId: 'device_12345678901234567890' },
    });
    const token = await service.execute({
      purpose: 'passwordless-login', appId: 'app-a', appSlug: 'merchant',
      body: { email: 'sam@example.com', method: 'token' },
    });

    expect(otp).toMatchObject({ method: 'otp', proof: '123456', recipientEmail: 'sam@example.com' });
    expect(token).toMatchObject({ method: 'token', proof: 'opaque-proof-token', recipientEmail: 'sam@example.com' });
    expect(rateLimits.consume.mock.calls[0][0]).toBe(rateLimits.consume.mock.calls[1][0]);
    expect(otpRepository.replace).toHaveBeenCalledWith(expect.objectContaining({
      operation: expect.objectContaining({
        purpose: 'passwordless-login',
        data: { deviceDigest: 'device-digest' },
      }),
    }));
    expect(store.issueToken).toHaveBeenCalledWith(expect.objectContaining({
      purpose: 'passwordless-login',
      data: { deviceDigest: null },
    }));
  });

  it('returns the same opaque response shape for an ineligible address and stores no proof', async () => {
    dataSource.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const result = await service.execute({
      purpose: 'passwordless-login', appId: 'app-a', appSlug: 'merchant',
      body: { email: 'unknown@example.com', method: 'otp' },
    });

    expect(result).toMatchObject({
      challengeId: expect.any(String), method: 'otp', expiresAt: expect.any(String),
      proof: null, recipientEmail: null,
    });
    expect(otpRepository.replace).not.toHaveBeenCalled();
    expect(store.issueToken).not.toHaveBeenCalled();
  });

  it('returns 403 for an active account whose email has not been verified', async () => {
    dataSource.query.mockResolvedValueOnce([{
      user_id: 'user-a', email: 'sam@example.com', credential_version: '4',
      email_verified_at: null,
    }]);

    await expect(service.execute({
      purpose: 'passwordless-login', appId: 'app-a', appSlug: 'merchant',
      body: { email: 'sam@example.com', method: 'otp' },
    })).rejects.toMatchObject({ status: 403 });

    expect(rateLimits.consume).toHaveBeenCalledTimes(1);
    expect(otpRepository.replace).not.toHaveBeenCalled();
    expect(store.issueToken).not.toHaveBeenCalled();
  });

  it('does not issue email verification proof to a phone-only account without an email', async () => {
    dataSource.query.mockResolvedValueOnce([{
      user_id: 'user-phone', email: null, credential_version: '4', email_verified_at: null,
    }]);

    await expect(service.execute({
      purpose: 'email-verification', appId: 'app-a', appSlug: 'merchant',
      body: { userId: 'user-phone', method: 'otp' },
    })).rejects.toBeInstanceOf(ConflictException);

    expect(otpRepository.replace).not.toHaveBeenCalled();
    expect(store.issueToken).not.toHaveBeenCalled();
  });

  it('returns the deletion timestamp for a matching soft-deleted account', async () => {
    const deletedAt = '2026-12-06T04:12:30.000Z';
    dataSource.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        user_id: 'user-deleted', email: 'sam@example.com', deleted_at: deletedAt,
      }]);

    await expect(service.execute({
      purpose: 'passwordless-login', appId: 'app-a', appSlug: 'merchant',
      body: { email: 'sam@example.com', method: 'otp' },
    })).rejects.toMatchObject({
      status: 403,
      response: {
        code: 'ACCOUNT_DELETED',
        details: { deletedAt },
      },
    });

    expect(rateLimits.consume).toHaveBeenCalledTimes(1);
    expect(otpRepository.replace).not.toHaveBeenCalled();
    expect(store.issueToken).not.toHaveBeenCalled();
  });

  it('binds device verification issuance to the correct account, version, and device digest', async () => {
    const result = await service.execute({
      purpose: 'device-verification', appId: 'app-a', appSlug: 'merchant',
      body: {
        userId: 'user-a', credentialVersion: '4',
        deviceId: 'device_12345678901234567890', method: 'otp',
      },
    });

    expect(result).toMatchObject({ method: 'otp', proof: '123456' });
    expect(dataSource.query).toHaveBeenCalledWith(expect.stringContaining('u.credential_version = $3::bigint'), [
      'user-a', 'app-a', '4',
    ]);
    expect(otpRepository.replace).toHaveBeenCalledWith(expect.objectContaining({
      operation: expect.objectContaining({
        purpose: 'device-verification',
        target: 'device-digest',
        data: { deviceDigest: 'device-digest' },
      }),
    }));
  });
});
