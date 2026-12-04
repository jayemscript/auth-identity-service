import {
  findApplicationPolicy,
  resolveEffectivePolicy,
} from './application-policy.repository';

describe('application policy repository', () => {
  it('returns only explicitly configured app policy entries', async () => {
    const manager = {
      query: jest.fn().mockResolvedValue([
        { key: 'account.approval', value: 'email_verification' },
        { key: 'session.idle_timeout_minutes', value: 3600 },
      ]),
    };

    await expect(findApplicationPolicy(manager as never, 'app-1')).resolves.toEqual({
      'account.approval': 'email_verification',
      'session.idle_timeout_minutes': 3600,
    });
  });

  it('resolves catalog defaults and an app policy without project settings', async () => {
    const manager = {
      query: jest.fn().mockResolvedValue([
        { key: 'account.approval', value: 'email_verification' },
        { key: 'session.max_concurrent', value: 8 },
      ]),
    };

    const effective = await resolveEffectivePolicy(manager as never, 'app-1');
    expect(effective).toMatchObject({
      'account.approval': 'email_verification',
      'session.max_concurrent': 8,
    });
    expect(manager.query).toHaveBeenCalledTimes(1);
    expect(manager.query.mock.calls[0][0]).not.toContain('system.settings');
  });

  it('uses the legacy verification flag only when approval is omitted', async () => {
    const manager = {
      query: jest.fn().mockResolvedValue([
        { key: 'email_verification.required', value: true },
      ]),
    };
    await expect(resolveEffectivePolicy(manager as never, 'app-1')).resolves.toMatchObject({
      'account.approval': 'email_verification',
    });

    manager.query.mockResolvedValueOnce([
      { key: 'email_verification.required', value: true },
      { key: 'account.approval', value: 'auto_approve' },
    ]);
    await expect(resolveEffectivePolicy(manager as never, 'app-1')).resolves.toMatchObject({
      'account.approval': 'auto_approve',
    });
  });
});
