import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { issueApplicationCredential } from '../../../src/modules/system/commands/application-credential';

describe('issueApplicationCredential', () => {
  it('locks the app, revokes its active key, and inserts a replacement without scope or expiry fields', async () => {
    const manager = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ id: 'app-id' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
    } as unknown as Pick<EntityManager, 'query'>;

    const issued = await issueApplicationCredential(manager, 'app-id');

    expect(manager.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FOR UPDATE'),
      ['app-id'],
    );
    expect(manager.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('SET revoked_at = COALESCE(revoked_at, now())'),
      ['app-id'],
    );
    const [insertSql, insertParameters] = (manager.query as jest.Mock).mock
      .calls[2];
    expect(insertSql).toContain(
      'INSERT INTO apps.application_credentials(id, application_id, secret_hash)',
    );
    expect(insertSql).not.toContain('scope');
    expect(insertSql).not.toContain('expires_at');
    expect(insertParameters).toEqual([
      expect.any(String),
      'app-id',
      expect.any(String),
    ]);
    const [credentialId, secret] = issued.value.split('.');
    expect(credentialId).toBe(issued.id);
    expect(secret).toBeTruthy();
    expect(insertParameters[0]).toBe(issued.id);
    expect(insertParameters[2]).toBe(
      createHash('sha256').update(secret).digest('hex'),
    );
  });

  it('does not revoke anything when the app is unavailable', async () => {
    const manager = {
      query: jest.fn().mockResolvedValueOnce([]),
    } as unknown as Pick<EntityManager, 'query'>;

    await expect(issueApplicationCredential(manager, 'inactive-app')).rejects.toThrow(
      'The app is not active or does not exist.',
    );
    expect(manager.query).toHaveBeenCalledTimes(1);
  });
});
