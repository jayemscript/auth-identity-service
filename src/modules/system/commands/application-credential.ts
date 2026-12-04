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
  name: string,
  scopes: readonly string[],
  expiresAt: Date | null = null,
): Promise<IssuedApplicationCredential> {
  const id = randomBytes(16).toString('hex');
  const secret = randomBytes(32).toString('base64url');
  const secretHash = createHash('sha256').update(secret).digest('hex');

  await manager.query(
    `INSERT INTO apps.application_credentials(id, application_id, name, secret_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, applicationId, name, secretHash, expiresAt],
  );
  for (const scope of new Set(scopes)) {
    await manager.query(
      `INSERT INTO apps.application_credential_scopes(credential_id, scope) VALUES ($1, $2)`,
      [id, scope],
    );
  }

  return { id, value: `${id}.${secret}` };
}
