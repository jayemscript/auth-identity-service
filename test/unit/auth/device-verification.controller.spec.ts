jest.mock('../../../src/common/security/sign-access-token', () => ({
  signAccessToken: jest.fn().mockResolvedValue('access-token'),
}));
import { DeviceVerificationController } from '../../../src/modules/auth/controllers/device-verification.controller';

describe('DeviceVerificationController', () => {
  const credentials = { execute: jest.fn() };
  const finalizer = { execute: jest.fn() };
  const issues = { execute: jest.fn() };
  const verifier = { execute: jest.fn() };
  const action = { execute: jest.fn() };
  const lock = { run: jest.fn((_app: string, _purpose: string, task: () => Promise<unknown>) => task()) };
  let controller: DeviceVerificationController;

  const credential = {
    appId: 'app-a', appSlug: 'merchant', userId: 'user-a',
    credentialVersion: '4', loginContact: { method: 'email' as const, value: 'sam@example.com' }, identifierHash: 'a'.repeat(64),
    ipAddress: '192.0.2.5',
  };
  const body = {
    identifier: 'sam@example.com', password: 'password-value',
    deviceId: 'device_12345678901234567890', method: 'otp' as const,
  };
  const request = {
    ip: '192.0.2.5',
    header: jest.fn(() => 'merchant'),
    applicationCredential: { appId: 'app-a', id: 'credential-a' },
  } as never;
  const responseFactory = () => ({
    status: jest.fn(function (this: { json: jest.Mock }) { return this; }),
    json: jest.fn(),
    setHeader: jest.fn(),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    credentials.execute.mockResolvedValue(credential);
    finalizer.execute.mockResolvedValue(undefined);
    issues.execute.mockResolvedValue({
      challengeId: 'otp_challenge', method: 'otp', expiresAt: 'later',
      proof: '123456', recipientEmail: 'sam@example.com',
    });
    lock.run.mockImplementation((_app: string, _purpose: string, task: () => Promise<unknown>) => task());
    controller = new DeviceVerificationController(
      credentials as never, finalizer as never, issues as never,
      verifier as never, action as never, lock as never,
    );
  });

  it('returns 202 without a session for an unverified device', async () => {
    const response = responseFactory();
    await controller.start(body, request, response as never);

    expect(response.status).toHaveBeenCalledWith(202);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ challengeId: 'otp_challenge' }),
    }));
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(issues.execute).toHaveBeenCalledWith(expect.objectContaining({
      purpose: 'device-verification',
      body: expect.objectContaining({ userId: 'user-a', credentialVersion: '4' }),
    }));
  });

  it('returns 201 directly for a device verified at the current credential version', async () => {
    finalizer.execute.mockResolvedValue({
      userName: 'Sam', sessionId: 'session-a', accessToken: 'access', refreshToken: 'refresh',
      accessTokenExpiresAt: 'soon', refreshTokenExpiresAt: 'later',
    });
    const response = responseFactory();

    await controller.start(body, request, response as never);

    expect(response.status).toHaveBeenCalledWith(201);
    expect(issues.execute).not.toHaveBeenCalled();
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sessionId: 'session-a' }),
    }));
  });
});
