import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

type QueryManager = Pick<EntityManager, 'query'>;

export const LOGIN_FAILURE_THRESHOLD = 10;
export const LOGIN_FAILURE_WINDOW_MINUTES = 15;

export function lockoutDurationMinutes(previousLockouts: number): number {
  if (previousLockouts === 0) return 1;
  if (previousLockouts === 1) return 2;
  return 5;
}

@Injectable()
export class LoginAttemptsService {
  async lockSubject(manager: QueryManager, applicationId: string, identifierHash: string): Promise<void> {
    await manager.query(
      `SELECT pg_advisory_xact_lock(hashtext($1))`,
      [`${applicationId}:${identifierHash}`],
    );
  }

  async isLocked(manager: QueryManager, applicationId: string, identifierHash: string): Promise<boolean> {
    const [row] = await manager.query(
      `SELECT 1 FROM security.account_lockouts
       WHERE application_id = $1 AND subject_hash = decode($2, 'hex')
         AND unlocked_at IS NULL AND deleted_at IS NULL AND locked_until > clock_timestamp()
       LIMIT 1`,
      [applicationId, identifierHash],
    );
    return Boolean(row);
  }

  async recordFailure(manager: QueryManager, input: {
    applicationId: string;
    identifierHash: string;
    userId?: string;
    ipAddress?: string;
    threshold: number;
  }): Promise<boolean> {
    await manager.query(
      `INSERT INTO security.login_attempts(application_id, subject_hash, user_id, ip_address, succeeded, attempted_at)
       VALUES ($1, decode($2, 'hex'), $4, $3, false, clock_timestamp())`,
      [input.applicationId, input.identifierHash, input.ipAddress ?? null, input.userId ?? null],
    );
    if (input.threshold <= 0) return false;
    const [count] = await manager.query(
      `SELECT count(*)::int AS count FROM security.login_attempts
       WHERE application_id = $1 AND subject_hash = decode($2, 'hex')
         AND deleted_at IS NULL
         AND succeeded = false AND attempted_at >= clock_timestamp() - ($3::int * interval '1 minute')
         AND attempted_at > GREATEST(
           COALESCE((SELECT max(success.attempted_at) FROM security.login_attempts success
             WHERE success.application_id = $1 AND success.subject_hash = decode($2, 'hex')
               AND success.deleted_at IS NULL AND success.succeeded), '-infinity'),
           COALESCE((SELECT max(lockout.created_at) FROM security.account_lockouts lockout
             WHERE lockout.application_id = $1 AND lockout.subject_hash = decode($2, 'hex')
               AND lockout.deleted_at IS NULL), '-infinity')
         )`,
      [input.applicationId, input.identifierHash, LOGIN_FAILURE_WINDOW_MINUTES],
    );
    if (Number(count?.count ?? 0) < input.threshold) return false;
    const [previousLockouts] = await manager.query(
      `SELECT count(*)::int AS count
       FROM security.account_lockouts lockout
       WHERE lockout.application_id = $1
         AND lockout.subject_hash = decode($2, 'hex')
         AND lockout.deleted_at IS NULL
         AND lockout.created_at >= clock_timestamp() - interval '1 hour'
         AND lockout.created_at > COALESCE(
           (SELECT max(success.attempted_at) FROM security.login_attempts success
            WHERE success.application_id = $1
              AND success.subject_hash = decode($2, 'hex')
              AND success.deleted_at IS NULL AND success.succeeded),
           '-infinity'
         )`,
      [input.applicationId, input.identifierHash],
    );
    const durationMinutes = lockoutDurationMinutes(Number(previousLockouts?.count ?? 0));
    await manager.query(
      `INSERT INTO security.account_lockouts(application_id, subject_hash, user_id, failed_attempts, locked_until, created_at)
       VALUES ($1, decode($2, 'hex'), $3, $4,
         clock_timestamp() + ($5::int * interval '1 minute'), clock_timestamp())`,
      [
        input.applicationId,
        input.identifierHash,
        input.userId ?? null,
        Number(count?.count ?? 0),
        durationMinutes,
      ],
    );
    return true;
  }

  async recordSuccess(manager: QueryManager, input: {
    applicationId: string;
    identifierHash: string;
    userId: string;
  }): Promise<void> {
    await manager.query(
      `INSERT INTO security.login_attempts(application_id, subject_hash, user_id, succeeded, attempted_at)
       VALUES ($1, decode($2, 'hex'), $3, true, clock_timestamp())`,
      [input.applicationId, input.identifierHash, input.userId],
    );
  }
}
