jest.mock('../../../src/common/security/sign-access-token', () => ({
  signAccessToken: jest.fn().mockResolvedValue('access-token'),
}));
import { PasswordlessAuthController } from '../../../src/modules/auth/controllers/passwordless-auth.controller';

describe('PasswordlessAuthController', () => {
  const issue = { execute: jest.fn() };
  const verify = { execute: jest.fn() };
  const claim = { execute: jest.fn() };
  const lock = { run: jest.fn((_app: string, _purpose: string, task: () => Promise<unknown>) => task()) };
  const finalizer = { execute: jest.fn() };
  let controller: PasswordlessAuthController;
  const request = {
    applicationCredential: { id: 'credential-a', appId: 'app-a' },
    header: jest.fn(() => 'merchant'),
    ip: '192.0.2.5',
  } as never;
  const response = () => ({ setHeader: jest.fn() });
  const identity = {
    appId: 'app-a', appSlug: 'merchant', userId: 'user-a', credentialVersion: '4',
    recipientEmail: 'sam@example.com', sessionId: null, target: 'user-a', data: { deviceDigest: null },
    decoy: false, expiresAt: Date.now() + 60_000,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    issue.execute.mockResolvedValue({
      challengeId: 'otp_challenge', method: 'otp', expiresAt: 'later',
      proof: '123456', recipientEmail: 'sam@example.com',
    });
    verify.execute.mockResolvedValue({ actionToken: 'action-token', expiresAt: 'later' });
    claim.execute.mockReturnValue(identity);
    finalizer.execute.mockResolvedValue({
      userName: 'Sam', sessionId: 'session-a', accessToken: 'access-token', refreshToken: 'refresh-token',
      accessTokenExpiresAt: 'soon', refreshTokenExpiresAt: 'later',
    });
    lock.run.mockImplementation((_app: string, _purpose: string, task: () => Promise<unknown>) => task());
    controller = new PasswordlessAuthController(
      issue as never, verify as never, claim as never, lock as never, finalizer as never,
    );
  });

  it('uses the same passwordless purpose for OTP and token issue routes', async () => {
    await controller.issueOtp({ email: 'sam@example.com' }, request, response() as never);
    await controller.issueMagicLink({ email: 'sam@example.com' }, request, response() as never);

    expect(issue.execute).toHaveBeenNthCalledWith(1, expect.objectContaining({
      purpose: 'passwordless-login', body: { email: 'sam@example.com', deviceId: undefined, method: 'otp' },
    }));
    expect(issue.execute).toHaveBeenNthCalledWith(2, expect.objectContaining({
      purpose: 'passwordless-login', body: { email: 'sam@example.com', deviceId: undefined, method: 'token' },
    }));
  });

  it('verifies a proof against its original optional device binding', async () => {
    const res = response();
    await controller.verify('token_challenge', {
      proof: 'proof-value', deviceId: 'device_12345678901234567890',
    }, request, res as never);

    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(verify.execute).toHaveBeenCalledWith(expect.objectContaining({
      purpose: 'passwordless-login', challengeId: 'token_challenge',
      proof: 'proof-value', deviceId: 'device_12345678901234567890', verifyDeviceBinding: true,
    }));
  });

  it('creates a session only during completion after consuming the action token', async () => {
    const res = response();
    await controller.complete('otp_challenge', { actionToken: 'action-token' }, request, res as never);

    expect(claim.execute).toHaveBeenCalledWith(expect.objectContaining({
      appId: 'app-a', purpose: 'passwordless-login', challengeId: 'otp_challenge',
      actionToken: 'action-token', verifyDeviceBinding: true,
    }));
    expect(finalizer.execute).toHaveBeenCalledWith(expect.objectContaining({
      appId: 'app-a', appSlug: 'merchant', userId: 'user-a',
      credentialVersion: '4', expectedLoginContact: { method: 'email', value: 'sam@example.com' },
    }));
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });
});
