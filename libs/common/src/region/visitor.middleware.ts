import { NextFunction, Response } from 'express';
import { isIP } from 'net';
import { safeEqual } from '../security/crypto.service';
import { parseCountry } from './region';
import { VisitorRequest } from './region.gate';

/**
 * Browsers reach the API through the website's proxy, so the socket address is
 * the proxy's and every visitor would share one rate limit. The proxy sends the
 * visitor's address and country with a shared secret; without a valid secret
 * both are ignored, so nobody can pick their own IP or country.
 */
export function visitorMiddleware(secret: string | undefined) {
  return (req: VisitorRequest, _res: Response, next: NextFunction): void => {
    const ip = req.headers['x-visitor-ip'];
    const country = req.headers['x-visitor-country'];
    const proof = req.headers['x-proxy-secret'];
    delete req.headers['x-proxy-secret'];
    const trusted =
      Boolean(secret) &&
      typeof proof === 'string' &&
      safeEqual(proof, secret ?? '');
    req.visitorCountry = trusted ? parseCountry(country) : null;
    if (trusted && typeof ip === 'string' && isIP(ip)) {
      Object.defineProperty(req, 'ip', { value: ip, configurable: true });
    }
    next();
  };
}
