export { CommonModule } from './common.module';
export { errorMessage } from './errors/error-message';
export { CurrentUser } from './decorators/current-user.decorator';
export { Public } from './decorators/public.decorator';
export { JwtGuard } from './guards/jwt.guard';
export { InternalGuard } from './guards/internal.guard';
export {
  ERROR_REPORTER,
  HttpExceptionFilter,
} from './filters/http-exception.filter';
export type { ErrorReporter } from './filters/http-exception.filter';
export { LoggingInterceptor } from './interceptors/logging.interceptor';
export { ResponseInterceptor } from './interceptors/response.interceptor';
export type {
  ApiSuccessResponse,
  ApiErrorResponse,
  ApiResponse,
} from './interfaces/api-response.interface';
export {
  CORRELATION_HEADER,
  getCorrelationId,
  runWithCorrelation,
} from './correlation/correlation';
export { CorrelationMiddleware } from './correlation/correlation.middleware';
export {
  REDIS_CLIENT,
  RedisModule,
  createRedisClient,
} from './redis/redis.module';
export {
  RateLimit,
  RateLimitGuard,
  RateLimiter,
  clientIp,
} from './rate-limit/rate-limit';
export type { RateLimitResult, RateLimitRule } from './rate-limit/rate-limit';
export {
  CryptoService,
  hmacSha256,
  safeEqual,
  sha256,
} from './security/crypto.service';
export {
  UnsafeUrlError,
  assertPublicHttpUrl,
  createSafeLookup,
  assertPublicRedirect,
  isPrivateAddress,
} from './security/url-guard';
export {
  HealthModule,
  HealthRegistry,
  HealthController,
} from './health/health';
export type {
  DependencyCheck,
  DependencyStatus,
  ReadinessReport,
} from './health/health';
export {
  AlertGate,
  evaluateGate,
  alertGateKeys,
  ALERT_GATE_TTL_SECONDS,
} from './alerting/alert-gate';
export type { AlertGateStore, GateDecision } from './alerting/alert-gate';
export { bootstrapService } from './bootstrap/bootstrap';
export type { BootstrapOptions } from './bootstrap/bootstrap';
export {
  DemoAllowed,
  DEMO_ALLOWED_KEY,
} from './decorators/demo-allowed.decorator';
export { IS_PUBLIC_KEY } from './decorators/public.decorator';
export type { AuthUser } from './interfaces/auth-user.interface';
export { LivePublisher } from './live/live-publisher';
export { visitorIpMiddleware } from './rate-limit/visitor-ip.middleware';
export { closeOnSignal } from './bootstrap/graceful-shutdown';
