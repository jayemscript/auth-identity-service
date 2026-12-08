import { createHmac, timingSafeEqual } from 'node:crypto';

export function createOTP(secret: string | Uint8Array | ArrayBuffer, options?: { digits?: number; period?: number }) {
  const digits = options?.digits ?? 6;
  const period = options?.period ?? 30;
  const key = secret instanceof ArrayBuffer
    ? Buffer.from(secret)
    : typeof secret === 'string' ? Buffer.from(secret) : Buffer.from(secret);

  const hotp = async (counter: number): Promise<string> => {
    const counterBytes = Buffer.alloc(8);
    counterBytes.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac('sha1', key).update(counterBytes).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary = ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    return String(binary % (10 ** digits)).padStart(digits, '0');
  };

  return {
    hotp,
    totp: () => hotp(Math.floor(Date.now() / (period * 1_000))),
    verify: async (value: string, verifyOptions?: { window?: number }) => {
      const current = Math.floor(Date.now() / (period * 1_000));
      const window = verifyOptions?.window ?? 1;
      const candidate = Buffer.from(value);
      for (let step = Math.max(0, current - window); step <= current + window; step += 1) {
        const expected = Buffer.from(await hotp(step));
        if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) return true;
      }
      return false;
    },
    url: (issuer: string, account: string) => {
      const secretValue = encodeBase32(key);
      const label = encodeURIComponent(`${issuer}:${account}`);
      const query = new URLSearchParams({ issuer, secret: secretValue, algorithm: 'SHA1', digits: String(digits), period: String(period) });
      return `otpauth://totp/${label}?${query.toString()}`;
    },
  };
}

function encodeBase32(value: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let current = 0;
  let output = '';
  for (const byte of value) {
    current = (current << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(current >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(current << (5 - bits)) & 31];
  return output;
}
