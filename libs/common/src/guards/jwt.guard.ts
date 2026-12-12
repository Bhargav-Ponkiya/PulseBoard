import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Request } from 'express';
import { DEMO_ALLOWED_KEY } from '../decorators/demo-allowed.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthUser } from '../interfaces/auth-user.interface';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global JWT guard. Routes marked @Public() skip it. The shared demo account is
 * read-only: it may only call safe methods, plus routes marked @DemoAllowed().
 */
@Injectable()
export class JwtGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  /** Authenticates the request and enforces the demo account's read-only rule. */
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets))
      return true;

    const authenticated = (await super.canActivate(context)) as boolean;
    if (!authenticated) return false;

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    if (request.user?.isDemo && !SAFE_METHODS.has(request.method)) {
      const allowed = this.reflector.getAllAndOverride<boolean>(
        DEMO_ALLOWED_KEY,
        targets,
      );
      if (!allowed) {
        throw new ForbiddenException(
          'The demo workspace is read-only. Create a free account to make changes.',
        );
      }
    }
    return true;
  }
}
