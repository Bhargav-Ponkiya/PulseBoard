import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
/** Allowed check intervals (seconds). The minimum keeps free-tier message and storage budgets safe. */
export const MONITOR_INTERVALS = [60, 120, 300, 600, 900, 1800, 3600] as const;

export class CreateMonitorDto {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  name: string;

  @Transform(trim)
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true, require_tld: true },
    { message: 'Enter a full http(s) URL' },
  )
  url: string;

  @IsOptional()
  @Transform(trim)
  @Matches(/^[\w.-]{1,100}$/, {
    message: 'service may contain letters, digits, ".", "_" and "-" only',
  })
  service?: string;

  @IsOptional()
  @IsIn(MONITOR_INTERVALS)
  intervalSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatus?: number;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(30000)
  timeoutMs?: number;
}

export class UpdateMonitorDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true, require_tld: true },
    { message: 'Enter a full http(s) URL' },
  )
  url?: string;

  @IsOptional()
  @Transform(trim)
  @Matches(/^[\w.-]{1,100}$/)
  service?: string;

  @IsOptional()
  @IsIn(MONITOR_INTERVALS)
  intervalSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatus?: number;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(30000)
  timeoutMs?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
