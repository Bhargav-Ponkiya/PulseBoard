import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service';

const withKey = (key: string): CryptoService =>
  new CryptoService({ getOrThrow: () => key } as unknown as ConfigService);

describe('signed tokens', () => {
  const crypto = withKey('a'.repeat(32));
  const token = crypto.generateSignedToken('pb_mcp_');

  it('recognises its own tokens', () => {
    expect(token).toMatch(/^pb_mcp_[\w-]{43}$/);
    expect(crypto.isSignedToken('pb_mcp_', token)).toBe(true);
  });

  it('rejects changed, cut, extended and foreign tokens', () => {
    const flipped = token[10] === 'A' ? 'B' : 'A';
    for (const bad of [
      token.slice(0, 10) + flipped + token.slice(11),
      token.slice(0, -1),
      `${token}A`,
      token.replace('pb_mcp_', 'pb_live_'),
      'pb_mcp_',
      '',
    ])
      expect(crypto.isSignedToken('pb_mcp_', bad)).toBe(false);
    expect(withKey('b'.repeat(32)).isSignedToken('pb_mcp_', token)).toBe(false);
  });
});
