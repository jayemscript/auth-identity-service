import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
jest.mock('../../../auth/better-auth', () => ({
  auth: { api: { signUpEmail: jest.fn() } },
}));
import { auth } from '../../../auth/better-auth';
import { RegisterUserService } from './register-user.service';
import { PolicyResolverService } from '../../policies';

describe('RegisterUserService', () => {
  const query = jest.fn();
  const transactionQuery = jest.fn();
  const dataSource = {
    manager: { query },
    transaction: jest.fn(
      (callback: (manager: { query: jest.Mock }) => unknown) =>
        callback({ query: transactionQuery }),
    ),
  };
  const policy = { execute: jest.fn() };
  const securityRules = { checkIp: jest.fn(), checkEmailDomain: jest.fn() };
  const auditLog = { execute: jest.fn() };
  const publishEvent = { execute: jest.fn() };
  let service: RegisterUserService;
  let signUp: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    query.mockReset().mockResolvedValue([{ id: 'app-1', status: 'active' }]);
    transactionQuery.mockReset().mockResolvedValue([]);
    policy.execute.mockReset().mockResolvedValue({
      'registration.mode': 'public',
    });
    signUp = auth.api.signUpEmail as unknown as jest.Mock;
    service = new RegisterUserService(
      dataSource as unknown as DataSource,
      policy as unknown as PolicyResolverService,
      securityRules as never,
      auditLog as never,
      publishEvent as never,
    );
  });

  it('rejects disabled public registration before creating an identity', async () => {
    policy.execute.mockResolvedValueOnce({ 'registration.mode': 'disabled' });

    await expect(
      service.execute({
        name: 'User',
        email: 'user@example.com',
        password: 'long-password',
        source: 'public_registration',
        applicationId: 'app-1',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(signUp).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['public', 'public_registration', true],
    ['any', 'public_registration', true],
    ['any', 'backend_registration', true],
    ['disabled', 'backend_registration', true],
    ['public', 'backend_registration', false],
    ['disabled', 'public_registration', false],
  ] as const)(
    'applies registration mode %s to %s',
    async (mode, source, allowed) => {
      policy.execute.mockResolvedValueOnce({ 'registration.mode': mode });
      signUp.mockResolvedValueOnce({ user: { id: 'user-1' } });

      const result = service.execute({
        name: 'User',
        email: 'user@example.com',
        password: 'long-password',
        source,
        applicationId: 'app-1',
      });

      if (allowed) {
        await expect(result).resolves.toEqual({ userId: 'user-1' });
      } else {
        await expect(result).rejects.toBeInstanceOf(ForbiddenException);
      }
    },
  );

  it('stores a user and an unverified app grant without email proof', async () => {
    signUp.mockResolvedValueOnce({ user: { id: 'user-1' } });

    await expect(
      service.execute({
        name: 'User',
        email: ' USER@example.com ',
        password: 'long-password',
        source: 'public_registration',
        applicationId: 'app-1',
      }),
    ).resolves.toEqual({ userId: 'user-1' });
    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('email_verified_at'),
      ['user-1', 'app-1', 'registration', false],
    );
  });

  it('accepts proof only when it matches the account email', async () => {
    await expect(
      service.execute({
        name: 'User',
        email: 'user@example.com',
        password: 'long-password',
        source: 'public_registration',
        applicationId: 'app-1',
        verifiedEmail: 'other@example.com',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(signUp).not.toHaveBeenCalled();
  });
});
