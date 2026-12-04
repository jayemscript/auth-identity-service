import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
jest.mock('../../../auth/better-auth', () => ({
  auth: { api: { signUpEmail: jest.fn() } },
}));
import { auth } from '../../../auth/better-auth';
import { RegisterUserService } from './register-user.service';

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
  const securityRules = { checkIp: jest.fn(), checkEmailDomain: jest.fn() };
  const auditLog = { execute: jest.fn() };
  const publishEvent = { execute: jest.fn() };
  let service: RegisterUserService;
  let signUp: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    query.mockReset().mockResolvedValue([{ id: 'app-1', status: 'active' }]);
    transactionQuery.mockReset().mockResolvedValue([]);
    signUp = auth.api.signUpEmail as unknown as jest.Mock;
    service = new RegisterUserService(
      dataSource as unknown as DataSource,
      securityRules as never,
      auditLog as never,
      publishEvent as never,
    );
  });

  it('creates a registration account and an unverified app grant without email proof', async () => {
    signUp.mockResolvedValueOnce({ user: { id: 'user-1' } });

    await expect(
      service.execute({
        name: 'User',
        email: ' USER@example.com ',
        password: 'long-password',
        source: 'registration',
        applicationId: 'app-1',
      }),
    ).resolves.toEqual({ userId: 'user-1' });
    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('email_verified_at'),
      ['user-1', 'app-1', 'registration', false],
    );
    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('SELECT id FROM identity.users'),
      ['user@example.com', null],
    );
    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('registration_cleanup_eligible'),
      ['user-1', 'registration', 'app-1'],
    );
    expect(signUp).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.objectContaining({ email: 'user@example.com' }),
    }));
  });

  it('accepts proof only when it matches the account email', async () => {
    await expect(
      service.execute({
        name: 'User',
        email: 'user@example.com',
        password: 'long-password',
        source: 'registration',
        applicationId: 'app-1',
        verifiedEmail: 'other@example.com',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(signUp).not.toHaveBeenCalled();
  });

  it('returns a conflict when registration matches an existing or archived identity', async () => {
    transactionQuery.mockResolvedValueOnce([{ id: 'existing-user' }]);

    await expect(
      service.execute({
        name: 'User',
        email: 'user@example.com',
        password: 'long-password',
        source: 'registration',
        applicationId: 'app-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(signUp).not.toHaveBeenCalled();
  });
});
