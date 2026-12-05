import {
  ConflictException,
  HttpException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import type { EntityManager } from 'typeorm';
import { isCredentialVersionCurrent } from '../challenge-rules';

const mutationLogger = new Logger('ChallengeMutation');

/** TypeORM 1.1 returns UPDATE/DELETE results as [rows, affectedCount]. */
export function unwrapQueryRows<T>(result: unknown): T[] {
  if (!Array.isArray(result)) return [];
  if (result.length === 2 && Array.isArray(result[0]) && typeof result[1] === 'number')
    return result[0] as T[];
  return result as T[];
}

export async function withMutationFallback<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    const candidate = error as {
      name?: unknown;
      code?: unknown;
      stack?: unknown;
      driverError?: {
        code?: unknown;
        constraint?: unknown;
        table?: unknown;
        column?: unknown;
      };
    };
    const driverError = candidate?.driverError;
    const code = driverError?.code ?? candidate?.code;
    if (code === '23505')
      throw new ConflictException('The requested identity value is already in use.');
    const safeLabel = (value: unknown): string | undefined =>
      typeof value === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(value)
        ? value
        : undefined;
    const stackLocation = typeof candidate?.stack === 'string'
      ? candidate.stack.split('\n').slice(1, 4).map((line) => line.trim()).join(' | ')
      : undefined;
    mutationLogger.error(`Identity mutation failed: ${JSON.stringify({
      name: safeLabel(candidate?.name),
      code: safeLabel(code),
      constraint: safeLabel(driverError?.constraint),
      table: safeLabel(driverError?.table),
      column: safeLabel(driverError?.column),
      stackLocation,
    })}`);
    throw new ServiceUnavailableException(
      'The identity change could not be completed right now. Request a fresh challenge and try again.',
    );
  }
}

export async function revokeUserSessions(
  manager: EntityManager,
  input: {
    applicationId: string;
    userId: string;
    actorUserId: string;
    reason: 'credential_changed' | 'account_deleted';
    auditLog: AuditLogService;
    publishEvent: PublishDomainEventService;
  },
): Promise<number> {
  const sessions = unwrapQueryRows<{ id: string }>(await manager.query(
    `UPDATE auth.sessions
     SET revoked_at = COALESCE(revoked_at, now()), updated_at = now()
     WHERE user_id = $1 AND (application_id = $2 OR application_id IS NULL)
       AND deleted_at IS NULL AND revoked_at IS NULL
     RETURNING id`,
    [input.userId, input.applicationId],
  ));
  for (const session of sessions) {
    await input.auditLog.execute(manager, {
      applicationId: input.applicationId,
      actorUserId: input.actorUserId,
      targetUserId: input.userId,
      action: 'session.revoked',
      changes: { sessionId: session.id, reason: input.reason },
    });
    await input.publishEvent.execute(manager, {
      applicationId: input.applicationId,
      eventType: 'session.revoked',
      aggregateType: 'session',
      aggregateId: session.id,
      payload: {
        sessionId: session.id,
        userId: input.userId,
        reason: input.reason,
      },
    });
  }
  return sessions.length;
}

export function assertCredentialVersion(
  row: { credential_version: number | string },
  expected: string | null,
): void {
  if (!isCredentialVersionCurrent(row.credential_version, expected))
    throw new ConflictException('Account credentials changed. Request a fresh challenge.');
}

export function assertRecentSessionRow(
  row: unknown,
): asserts row {
  if (!row)
    throw new ConflictException('The original recent session is no longer active. Request a fresh challenge.');
}
