import { Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { ChallengeOperation, ChallengePurpose, VerifiedChallenge } from '../challenge.types';

interface SaveOtpChallenge {
  challengeId: string;
  operation: ChallengeOperation;
  proofDigest: string;
  expiresAt: Date;
  maxAttempts: number;
}

@Injectable()
export class ChallengeOtpRepository {
  constructor(private readonly dataSource: DataSource) {}

  async invalidate(appId: string, purpose: ChallengePurpose, userId: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE challenges.otp_challenges
       SET consumed_at = now(), proof_digest = ''
       WHERE application_id = $1 AND purpose = $2 AND user_id = $3
         AND consumed_at IS NULL`,
      [appId, purpose, userId],
    );
  }

  async replace(input: SaveOtpChallenge): Promise<void> {
    const operation = input.operation;
    if (!operation.userId || !operation.grantId || !operation.target)
      throw new Error('OTP challenges require an account, grant, and operation target.');
    await this.dataSource.transaction((manager) => manager.query(
      `INSERT INTO challenges.otp_challenges
         (challenge_id, application_id, purpose, user_id, grant_id, recipient_email,
          credential_version, session_id, target, operation_data, proof_digest,
          expires_at, max_attempts, attempt_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, 0)
       ON CONFLICT (application_id, purpose, user_id) DO UPDATE SET
         challenge_id = EXCLUDED.challenge_id,
         grant_id = EXCLUDED.grant_id,
         recipient_email = EXCLUDED.recipient_email,
         credential_version = EXCLUDED.credential_version,
         session_id = EXCLUDED.session_id,
         target = EXCLUDED.target,
         operation_data = EXCLUDED.operation_data,
         proof_digest = EXCLUDED.proof_digest,
         expires_at = EXCLUDED.expires_at,
         max_attempts = EXCLUDED.max_attempts,
         attempt_count = 0,
         consumed_at = NULL,
         created_at = now()`,
      [
        input.challengeId, operation.appId, operation.purpose, operation.userId,
        operation.grantId, operation.recipientEmail, operation.credentialVersion,
        operation.sessionId, operation.target, JSON.stringify(operation.data),
        input.proofDigest, input.expiresAt, input.maxAttempts,
      ],
    ));
  }

  async claim(input: {
    challengeId: string;
    appId: string;
    purpose: ChallengePurpose;
    proofDigest: string;
    now: Date;
  }): Promise<VerifiedChallenge | undefined> {
    return this.dataSource.transaction(async (manager) => {
      const [row] = await manager.query(
        `SELECT challenge_id, application_id, purpose, user_id, grant_id,
                recipient_email, credential_version, session_id, target,
                operation_data, proof_digest, expires_at, max_attempts,
                attempt_count, consumed_at
         FROM challenges.otp_challenges
         WHERE challenge_id = $1 AND application_id = $2 AND purpose = $3
         FOR UPDATE`,
        [input.challengeId, input.appId, input.purpose],
      );
      if (!row || row.consumed_at || new Date(row.expires_at).getTime() <= input.now.getTime() ||
        Number(row.attempt_count) >= Number(row.max_attempts)) return undefined;

      if (!safeDigestEqual(String(row.proof_digest), input.proofDigest)) {
        await manager.query(
          `UPDATE challenges.otp_challenges
           SET attempt_count = attempt_count + 1,
               consumed_at = CASE WHEN attempt_count + 1 >= max_attempts THEN now() ELSE NULL END,
               proof_digest = CASE WHEN attempt_count + 1 >= max_attempts THEN '' ELSE proof_digest END
           WHERE challenge_id = $1`,
          [input.challengeId],
        );
        return undefined;
      }

      await manager.query(
        `UPDATE challenges.otp_challenges SET consumed_at = now(), proof_digest = ''
         WHERE challenge_id = $1 AND consumed_at IS NULL`,
        [input.challengeId],
      );
      const operation: ChallengeOperation = {
        purpose: row.purpose as ChallengePurpose,
        appId: row.application_id,
        userId: row.user_id,
        grantId: row.grant_id,
        recipientEmail: row.recipient_email,
        credentialVersion: row.credential_version === null ? null : String(row.credential_version),
        sessionId: row.session_id,
        target: row.target,
        data: (row.operation_data ?? {}) as Record<string, unknown>,
        decoy: false,
      };
      return { operation, expiresAt: new Date(row.expires_at).getTime() };
    });
  }
}

function safeDigestEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return leftBuffer.length === rightBuffer.length && leftBuffer.length > 0 &&
    timingSafeEqual(leftBuffer, rightBuffer);
}
