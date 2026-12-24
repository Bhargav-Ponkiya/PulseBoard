import { NextFunction, Request, Response } from 'express';
import { isIP } from 'net';
import { safeEqual } from '../security/crypto.service';

/**
 * Browsers reach the API through the website's proxy, so the socket address is
 * the proxy's and every visitor would share one rate limit. The proxy sends the
 * real address with a shared secret; without a valid secret the header is
 * ignored, so nobody can pick their own IP.
 */
export function visitorIpMiddleware(secret: string | undefined) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const ip = req.headers['x-visitor-ip'];
    const proof = req.headers['x-proxy-secret'];
    delete req.headers['x-proxy-secret'];
    if (
      secret &&
      typeof ip === 'string' &&
      typeof proof === 'string' &&
      isIP(ip) &&
      safeEqual(proof, secret)
    ) {
      Object.defineProperty(req, 'ip', { value: ip, configurable: true });
    }
    next();
  };
}
