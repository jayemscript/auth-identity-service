import {
  ConflictException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import type { EntityManager } from 'typeorm';
import { isCredentialVersionCurrent } from '../challenge-rules';

export async function withMutationFallback<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    const candidate = error as { code?: unknown; driverError?: { code?: unknown } };
    if (candidate?.code === '23505' || candidate?.driverError?.code === '23505')
      throw new ConflictException('The requested identity value is already in use.');
    throw new ServiceUnavailableException(
      'The identity change could not be completed right now. Request a fresh challenge and try again.',
    );
  }
}

export async function revokeUserSessions(
  manager: EntityManager,
  input: {
    userId: string;
    actorUserId: string;
    reason: 'credential_changed' | 'account_deleted';
    auditLog: AuditLogService;
    publishEvent: PublishDomainEventService;
  },
): Promise<number> {
  const sessions = await manager.query(
    `UPDATE auth.sessions
     SET revoked_at = COALESCE(revoked_at, now()), updated_at = now()
     WHERE user_id = $1 AND deleted_at IS NULL AND revoked_at IS NULL
     RETURNING id, application_id`,
    [input.userId],
  ) as Array<{ id: string; application_id: string }>;
  for (const session of sessions) {
    await input.auditLog.execute(manager, {
      applicationId: session.application_id,
      actorUserId: input.actorUserId,
      targetUserId: input.userId,
      action: 'session.revoked',
      changes: { sessionId: session.id, reason: input.reason },
    });
    await input.publishEvent.execute(manager, {
      applicationId: session.application_id,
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
