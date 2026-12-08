import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../security/services/audit-log.service';
import { PublishDomainEventService } from '../events/services/publish-domain-event.service';
import { unwrapQueryRows } from '../../common/database';

@Injectable()
export class TrustedDeviceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async list(input: { applicationId: string; userId: string; limit: number; offset: number }) {
    const limit = Math.min(Math.max(input.limit || 20, 1), 100);
    const offset = Math.max(input.offset || 0, 0);
    try {
      const rows = await this.dataSource.query(
        `SELECT d.id, d.first_seen_at AS "firstSeenAt", d.last_seen_at AS "lastSeenAt"
         FROM security.user_devices d
         JOIN identity.users u ON u.id = d.user_id AND u.application_id = d.application_id
         WHERE d.application_id = $1 AND d.user_id = $2 AND u.deleted_at IS NULL
           AND d.verified_credential_version = u.credential_version
         ORDER BY d.last_seen_at DESC, d.id
         LIMIT $3 OFFSET $4`,
        [input.applicationId, input.userId, limit, offset],
      );
      return rows.map((row: Record<string, unknown>) => ({
        id: String(row.id),
        firstSeenAt: new Date(String(row.firstSeenAt)).toISOString(),
        lastSeenAt: new Date(String(row.lastSeenAt)).toISOString(),
      }));
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Trusted devices are temporarily unavailable.');
    }
  }

  async forget(input: { applicationId: string; userId: string; deviceRecordId: string }) {
    try {
      return await this.dataSource.transaction(async (tx) => {
        const devices = unwrapQueryRows<{ id: string }>(await tx.query(
          `UPDATE security.user_devices SET verified_credential_version = NULL, last_seen_at = now()
           WHERE application_id = $1 AND user_id = $2 AND id = $3
             AND verified_credential_version IS NOT NULL
           RETURNING id`,
          [input.applicationId, input.userId, input.deviceRecordId],
        ));
        if (!devices.length) return { forgotten: 0 as const };

        const sessions = unwrapQueryRows<{ id: string }>(await tx.query(
          `UPDATE auth.sessions SET revoked_at = now(), updated_at = now()
           WHERE application_id = $1 AND user_id = $2 AND device_id = $3
             AND revoked_at IS NULL AND deleted_at IS NULL
           RETURNING id`,
          [input.applicationId, input.userId, input.deviceRecordId],
        ));
        for (const session of sessions) {
          await this.auditLog.execute(tx, {
            applicationId: input.applicationId,
            targetUserId: input.userId,
            action: 'session.revoked',
            changes: { sessionId: session.id, reason: 'trusted_device_forgotten' },
          });
          await this.publishEvent.execute(tx, {
            applicationId: input.applicationId,
            eventType: 'session.revoked',
            aggregateType: 'session',
            aggregateId: session.id,
            payload: { sessionId: session.id, userId: input.userId, reason: 'trusted_device_forgotten' },
          });
        }
        await this.auditLog.execute(tx, {
          applicationId: input.applicationId,
          actorUserId: input.userId,
          targetUserId: input.userId,
          action: 'device.forgotten',
          changes: { deviceId: input.deviceRecordId, revokedSessions: sessions.length },
        });
        return { forgotten: 1 as const };
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('The trusted device could not be forgotten right now.');
    }
  }
}
