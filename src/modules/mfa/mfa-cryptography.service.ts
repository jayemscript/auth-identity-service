import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createOTP } from '@better-auth/utils/otp';

const ENCRYPTION_KEY_ENV = 'MFA_TOTP_ENCRYPTION_KEY';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_WINDOW_STEPS = 1;

export function isFreshTotpStep(candidate: number, lastAccepted?: number | null): boolean {
  return Number.isInteger(candidate) && candidate >= 0 && (lastAccepted === null || lastAccepted === undefined || candidate > lastAccepted);
}

export function matchesDeviceBinding(actual: Buffer, expected: Buffer): boolean {
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

@Injectable()
export class MfaCryptographyService {
  generateTotpSecret(): Buffer {
    return randomBytes(20);
  }

  totpUri(secret: Buffer, issuer: string, account: string): string {
    return createOTP(secret, { digits: 6, period: TOTP_PERIOD_SECONDS }).url(issuer, account);
  }

  encryptSecret(secret: Buffer): Buffer {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey(), nonce);
    const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
  }

  decryptSecret(encrypted: Buffer): Buffer {
    try {
      const nonce = encrypted.subarray(0, 12);
      const tag = encrypted.subarray(12, 28);
      const ciphertext = encrypted.subarray(28);
      if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length === 0)
        throw new Error('Invalid encrypted TOTP secret.');
      const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey(), nonce);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new ServiceUnavailableException('MFA secret storage is unavailable.');
    }
  }

  async matchingTotpStep(secret: Buffer, code: string, now = Date.now()): Promise<number | undefined> {
    if (!/^\d{6}$/.test(code)) return undefined;
    const otp = createOTP(secret, { digits: 6, period: TOTP_PERIOD_SECONDS });
    const currentStep = Math.floor(now / (TOTP_PERIOD_SECONDS * 1_000));
    const matches: number[] = [];
    for (let step = Math.max(0, currentStep - TOTP_WINDOW_STEPS); step <= currentStep + TOTP_WINDOW_STEPS; step++) {
      if (constantTimeStringEqual(await otp.hotp(step), code)) matches.push(step);
    }
    return matches.length === 1 ? matches[0] : undefined;
  }

  generatePendingToken(): string {
    return randomBytes(32).toString('base64url');
  }

  generateOtpCode(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, '0');
  }

  generateBackupCode(): string {
    return randomBytes(10).toString('hex').toUpperCase();
  }

  totpStepAt(now = Date.now()): number {
    return Math.floor(now / (TOTP_PERIOD_SECONDS * 1_000));
  }

  nextTotpAt(now = Date.now()): string {
    const step = this.totpStepAt(now);
    return new Date((step + 1) * TOTP_PERIOD_SECONDS * 1_000).toISOString();
  }

  createBackupCodes(count = 10): { codes: string[]; digests: Buffer[] } {
    const codes = Array.from({ length: count }, () => this.generateBackupCode());
    return { codes, digests: codes.map((code) => this.digest(code, 'backup-code')) };
  }

  digest(value: string, purpose: string): Buffer {
    const key = createHmac('sha256', this.encryptionKey()).update('mfa-digest-key-v1').digest();
    return createHmac('sha256', key).update(`${purpose}\0${value}`).digest();
  }

  sameDigest(value: string, digest: Buffer, purpose: string): boolean {
    const candidate = this.digest(value, purpose);
    return candidate.length === digest.length && timingSafeEqual(candidate, digest);
  }

  private encryptionKey(): Buffer {
    const value = process.env[ENCRYPTION_KEY_ENV]?.trim();
    if (!value || !/^[a-fA-F0-9]{64}$/.test(value))
      throw new ServiceUnavailableException(`${ENCRYPTION_KEY_ENV} must be configured as 64 hexadecimal characters.`);
    return Buffer.from(value, 'hex');
  }
}

function constantTimeStringEqual(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}
