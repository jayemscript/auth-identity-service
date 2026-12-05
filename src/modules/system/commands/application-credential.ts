import { createHash, randomBytes } from 'node:crypto';
import type { EntityManager } from 'typeorm';

type CredentialManager = Pick<EntityManager, 'query'>;

export interface IssuedApplicationCredential {
  id: string;
  value: string;
}

export async function issueApplicationCredential(
  manager: CredentialManager,
  applicationId: string,
): Promise<IssuedApplicationCredential> {
  const [application] = await manager.query(
    `SELECT id FROM apps.applications
     WHERE id = $1 AND status = 'active'
     FOR UPDATE`,
    [applicationId],
  );
  if (!application) throw new Error('The app is not active or does not exist.');
  await manager.query(
    `UPDATE apps.application_credentials
     SET revoked_at = COALESCE(revoked_at, now())
     WHERE application_id = $1 AND revoked_at IS NULL`,
    [applicationId],
  );

  const id = randomBytes(16).toString('hex');
  const secret = randomBytes(32).toString('base64url');
  const secretHash = createHash('sha256').update(secret).digest('hex');

  await manager.query(
    `INSERT INTO apps.application_credentials(id, application_id, secret_hash)
     VALUES ($1, $2, $3)`,
    [id, applicationId, secretHash],
  );

  return { id, value: `${id}.${secret}` };
}
