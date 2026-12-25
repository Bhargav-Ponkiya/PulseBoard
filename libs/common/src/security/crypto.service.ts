import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto';

/** Constant-time string comparison that does not leak length via early exit. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/** SHA-256 hex digest. */
export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** HMAC-SHA256 hex digest. */
export function hmacSha256(secret: string, payload: string | Buffer): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

@Injectable()
export class CryptoService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const raw = config.getOrThrow<string>('ENCRYPTION_KEY');
    // Derive a fixed 32-byte key; also accepts the legacy "first 32 bytes" key below.
    this.key = createHash('sha256').update(raw).digest();
    this.legacyKey = Buffer.from(raw, 'utf8').subarray(0, 32);
  }

  private readonly legacyKey: Buffer;

  /** Encrypts with AES-256-GCM. Output format: `gcm:<iv>:<tag>:<ciphertext>` (hex). */
  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return `gcm:${iv.toString('hex')}:${tag.toString('hex')}:${data.toString('hex')}`;
  }

  /** Decrypts values produced by {@link encrypt} or by the legacy AES-256-CBC format. */
  decrypt(value: string): string {
    if (value.startsWith('gcm:')) {
      const [, ivHex, tagHex, dataHex] = value.split(':');
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.key,
        Buffer.from(ivHex, 'hex'),
      );
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      return Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
      ]).toString('utf8');
    }
    const [ivHex, dataHex] = value.split(':');
    if (!ivHex || !dataHex)
      throw new Error('Unrecognised encrypted value format');
    const decipher = createDecipheriv(
      'aes-256-cbc',
      this.legacyKey,
      Buffer.from(ivHex, 'hex'),
    );
    return Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  }

  /**
   * Generates a random token that ends in a signature only this server can make,
   * so {@link isSignedToken} can turn away made-up ones without a database query.
   */
  generateSignedToken(prefix: string): string {
    const random = randomBytes(24).toString('base64url');
    return `${prefix}${random}${this.tokenSignature(prefix, random)}`;
  }

  /** Whether a token came from {@link generateSignedToken} with this prefix. It may since have been revoked. */
  isSignedToken(prefix: string, token: string): boolean {
    if (!token.startsWith(prefix)) return false;
    const random = token.slice(prefix.length, prefix.length + 32);
    return safeEqual(
      token.slice(prefix.length + 32),
      this.tokenSignature(prefix, random),
    );
  }

  private tokenSignature(prefix: string, random: string): string {
    return createHmac('sha256', this.key)
      .update(`${prefix}${random}`)
      .digest('base64url')
      .slice(0, 11);
  }

  /** Generates a URL-safe random token with the given prefix, e.g. `pb_live_…`. */
  generateToken(prefix: string, bytes = 24): string {
    return `${prefix}${randomBytes(bytes).toString('base64url')}`;
  }
}
