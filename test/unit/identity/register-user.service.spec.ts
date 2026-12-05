import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
jest.mock('../../../src/auth/password-hashing', () => ({
  hashPassword: jest.fn().mockResolvedValue('hashed-password'),
}));
import { hashPassword } from '../../../src/auth/password-hashing';
import { RegisterUserService } from '../../../src/modules/identity/services/register-user.service';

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

  beforeEach(() => {
    jest.clearAllMocks();
    query.mockReset().mockResolvedValue([{ id: 'app-a', status: 'active' }]);
    transactionQuery.mockReset().mockImplementation((sql: string) =>
      Promise.resolve(sql.includes('apps.applications') ? [{ id: 'app-a' }] : []),
    );
    (hashPassword as jest.Mock).mockResolvedValue('hashed-password');
    service = new RegisterUserService(
      dataSource as unknown as DataSource,
      securityRules as never,
      auditLog as never,
      publishEvent as never,
    );
  });

  it('creates an unverified local account and credential for the selected app', async () => {
    await expect(
      service.execute({
        name: 'User',
        email: ' USER@example.com ',
        username: ' USERNAME ',
        password: 'long-password',
        source: 'registration',
        applicationId: 'app-a',
      }),
    ).resolves.toMatchObject({ userId: expect.any(String) });

    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('WHERE application_id = $1'),
      ['app-a', 'user@example.com', 'username'],
    );
    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringContaining('email_verified, email_verified_at'),
      [expect.any(String), 'app-a', 'User', 'user@example.com', 'username', null],
    );
    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringContaining("'credential'"),
      [expect.any(String), expect.any(String), 'hashed-password'],
    );
    expect(transactionQuery.mock.calls.some(([sql]) =>
      String(sql).includes('user_application_access'),
    )).toBe(false);
  });

  it('rejects duplicate email or username within the selected app', async () => {
    transactionQuery.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('FROM identity.users') ? [{ id: 'existing-user' }] : [],
    ));

    await expect(
      service.execute({
        name: 'User',
        email: 'user@example.com',
        password: 'long-password',
        source: 'registration',
        applicationId: 'app-a',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transactionQuery).toHaveBeenCalledTimes(2);
  });

  it('refuses to register against an unavailable app', async () => {
    query.mockResolvedValueOnce([]);

    await expect(
      service.execute({
        name: 'User',
        email: 'user@example.com',
        password: 'long-password',
        source: 'registration',
        applicationId: 'app-a',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });
});
