import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Unambiguous uppercase alphabet (omits 0, O, 1, I to avoid typing errors by players)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RAW_CODE_LENGTH = 8;

export class RoomCodeService {
  public constructor(private readonly hmacSecret: string) {
    if (!hmacSecret || hmacSecret.length < 16) {
      throw new Error('RoomCodeService requires a secret key of at least 16 characters');
    }
  }

  /**
   * Generates a cryptographically random 8-character private room invitation code (`XXXX-XXXX`),
   * returning >= 40 bits of uniform entropy via rejection sampling.
   */
  public generateCode(): string {
    const chars: string[] = [];
    const maxUnbiased = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length;

    while (chars.length < RAW_CODE_LENGTH) {
      const buf = randomBytes(16);
      for (let i = 0; i < buf.length && chars.length < RAW_CODE_LENGTH; i++) {
        const byte = buf[i];
        if (byte < maxUnbiased) {
          chars.push(CODE_ALPHABET[byte % CODE_ALPHABET.length]);
        }
      }
    }

    const raw = chars.join('');
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
  }

  /**
   * Normalizes user-entered invitation codes (uppercase, strips whitespace/hyphens).
   */
  public normalizeCode(input: string): string {
    return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  public isValidFormat(input: string): boolean {
    const normalized = this.normalizeCode(input);
    if (normalized.length !== RAW_CODE_LENGTH) return false;
    for (let i = 0; i < normalized.length; i++) {
      if (!CODE_ALPHABET.includes(normalized[i])) return false;
    }
    return true;
  }

  /**
   * Computes a keyed HMAC-SHA256 hex digest (64 chars) so plain room codes are never stored in PostgreSQL.
   */
  public hashCode(plainCode: string): string {
    const normalized = this.normalizeCode(plainCode);
    return createHmac('sha256', this.hmacSecret).update(normalized).digest('hex');
  }

  public verifyCodeAgainstHash(submittedCode: string, expectedHashHex: string): boolean {
    if (!this.isValidFormat(submittedCode)) return false;
    const submittedHex = this.hashCode(submittedCode);
    const a = Buffer.from(submittedHex, 'hex');
    const b = Buffer.from(expectedHashHex, 'hex');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}
