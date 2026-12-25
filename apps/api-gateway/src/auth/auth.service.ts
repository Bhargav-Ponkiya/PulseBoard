import {
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { REDIS_CLIENT } from '@app/common';
import { User } from '@app/database';
import {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  UpdateProfileDto,
} from './dto/auth.dto';
import {
  AccessTokenPayload,
  AuthResult,
  RefreshTokenPayload,
  SessionTokens,
} from './token.types';

const BCRYPT_ROUNDS = 12;
const DEMO_ACCESS_SECONDS = 2 * 60 * 60;
// Compared against when the email does not exist, so response time does not reveal accounts.
const DUMMY_HASH = bcrypt.hashSync(
  'pulseboard-timing-equaliser',
  BCRYPT_ROUNDS,
);

/** Parses "15m", "7d", "3600" into seconds. */
export function durationToSeconds(value: string): number {
  const match = /^(\d+)\s*([smhd]?)$/.exec(value.trim());
  if (!match) throw new Error(`Invalid duration "${value}"`);
  const n = Number(match[1]);
  const unit = match[2] || 's';
  return n * { s: 1, m: 60, h: 3600, d: 86400 }[unit as 's' | 'm' | 'h' | 'd'];
}

const sessionKey = (userId: string, jti: string): string =>
  `session:${userId}:${jti}`;

/**
 * Accounts and sessions. Access tokens are short-lived and stateless; refresh
 * tokens are rotated on every use and tracked per session in Redis (one key
 * per device), so logging out on one device does not affect the others and a
 * reused refresh token is rejected.
 */
@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Creates an account and starts a session. */
  async register(
    dto: RegisterDto,
    country: string | null,
  ): Promise<SessionTokens> {
    if (await this.users.exists({ where: { email: dto.email } })) {
      throw new ConflictException('An account with this email already exists');
    }
    const user = this.users.create({
      email: dto.email,
      name: dto.name,
      passwordHash: await bcrypt.hash(dto.password, BCRYPT_ROUNDS),
      isDemo: false,
      country,
    });
    try {
      await this.users.save(user);
    } catch {
      throw new ConflictException('An account with this email already exists');
    }
    return this.startSession(user, false, country);
  }

  /** Verifies credentials and starts a session. */
  async login(dto: LoginDto, country: string | null): Promise<SessionTokens> {
    const user = await this.users.findOne({
      where: { email: dto.email },
      select: {
        id: true,
        email: true,
        name: true,
        passwordHash: true,
        isActive: true,
        isDemo: true,
        country: true,
        createdAt: true,
      },
    });
    const valid = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? DUMMY_HASH,
    );
    if (!user || !valid || user.isDemo)
      throw new UnauthorizedException('Incorrect email or password');
    if (!user.isActive)
      throw new UnauthorizedException('This account is deactivated');
    return this.startSession(user, dto.rememberMe ?? false, country);
  }

  /** Rotates a refresh token: the old one stops working, a new pair is issued. */
  async refresh(
    refreshToken: string,
    country: string | null,
  ): Promise<SessionTokens> {
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException(
        'Your session has expired. Please sign in again.',
      );
    }
    const deleted = await this.redis.del(sessionKey(payload.sub, payload.jti));
    if (deleted === 0)
      throw new UnauthorizedException(
        'Your session has expired. Please sign in again.',
      );
    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user || !user.isActive)
      throw new UnauthorizedException('This account is no longer active');
    return this.startSession(user, false, country);
  }

  /** Ends the session belonging to this refresh token (other devices stay signed in). */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    const decoded = this.jwt.decode<RefreshTokenPayload | null>(refreshToken);
    if (decoded?.sub && decoded.jti)
      await this.redis.del(sessionKey(decoded.sub, decoded.jti));
  }

  /** Issues a 2-hour, read-only access token for the shared demo account (no refresh token). */
  async demoSession(user: User): Promise<AuthResult> {
    return this.signAccess(user, DEMO_ACCESS_SECONDS);
  }

  /** Returns the current user's profile. */
  async me(userId: string): Promise<AuthResult['user']> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    return this.toUser(user);
  }

  /** Updates the display name. */
  async updateProfile(
    userId: string,
    dto: UpdateProfileDto,
  ): Promise<AuthResult['user']> {
    await this.users.update({ id: userId }, { name: dto.name });
    return this.me(userId);
  }

  /** Changes the password after verifying the current one, and signs out other sessions. */
  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, passwordHash: true },
    });
    if (
      !user ||
      !(await bcrypt.compare(
        dto.currentPassword,
        user.passwordHash ?? DUMMY_HASH,
      ))
    ) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    await this.users.update(
      { id: userId },
      { passwordHash: await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS) },
    );
    const keys = await this.scanKeys(`session:${userId}:*`);
    if (keys.length > 0) await this.redis.del(...keys);
  }

  private async startSession(
    user: User,
    rememberMe: boolean,
    country: string | null,
  ): Promise<SessionTokens> {
    // Background AI work for this person's projects follows their latest country.
    if (user.country !== country)
      await this.users.update({ id: user.id }, { country });
    const access = await this.signAccess(
      user,
      durationToSeconds(this.config.get<string>('JWT_ACCESS_EXPIRY') ?? '15m'),
    );
    const refreshSeconds = rememberMe
      ? 30 * 86400
      : durationToSeconds(
          this.config.get<string>('JWT_REFRESH_EXPIRY') ?? '7d',
        );
    const jti = randomUUID();
    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, jti } satisfies RefreshTokenPayload,
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshSeconds,
        algorithm: 'HS256',
      },
    );
    await this.redis.set(sessionKey(user.id, jti), '1', 'EX', refreshSeconds);
    return { ...access, refreshToken, refreshMaxAgeMs: refreshSeconds * 1000 };
  }

  private async signAccess(user: User, seconds: number): Promise<AuthResult> {
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      demo: user.isDemo,
    };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_SECRET'),
      expiresIn: seconds,
      algorithm: 'HS256',
    });
    return {
      accessToken,
      accessTokenExpiresIn: seconds,
      user: this.toUser(user),
    };
  }

  private toUser(user: User): AuthResult['user'] {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      isDemo: user.isDemo,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private async scanKeys(pattern: string): Promise<string[]> {
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [next, batch] = await this.redis.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        100,
      );
      cursor = next;
      keys.push(...batch);
    } while (cursor !== '0');
    return keys;
  }
}
