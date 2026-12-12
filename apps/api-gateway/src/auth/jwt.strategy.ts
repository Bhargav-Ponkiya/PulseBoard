import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthUser } from '@app/common';
import { AccessTokenPayload } from './token.types';

/**
 * Validates short-lived access tokens without a database query: the token
 * carries everything a request needs, so idle dashboards do not keep the
 * (scale-to-zero) Postgres awake. Deactivation takes effect at the next
 * refresh, at most 15 minutes later.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      algorithms: ['HS256'],
    });
  }

  /** Maps the verified token payload to the request user. */
  validate(payload: AccessTokenPayload): AuthUser {
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      isDemo: payload.demo === true,
    };
  }
}
