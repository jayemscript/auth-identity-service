import { DataSource } from 'typeorm';
import { CheckAppAccessService } from '../../../src/modules/identity/services/check-app-access.service';

describe('CheckAppAccessService', () => {
  const query = jest.fn();
  let service: CheckAppAccessService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CheckAppAccessService({ query } as unknown as DataSource);
  });

  it('checks the account owned by the requested app', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);

    await expect(service.execute('user-a', 'merchant')).resolves.toEqual({
      allowed: true,
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('JOIN apps.applications a ON a.id = u.application_id'),
      ['user-a', 'merchant'],
    );
    expect(query.mock.calls[0][0]).not.toContain('user_application_access');
  });

  it('denies an identity that is not owned by the requested app', async () => {
    query.mockResolvedValue([]);

    await expect(service.execute('user-a', 'customer')).resolves.toEqual({
      allowed: false,
    });
  });
});
