import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { LOG_LEVELS, LogLevel } from '@app/contracts';

export class LogEntryDto {
  @IsIn(LOG_LEVELS)
  level: LogLevel;

  @IsString()
  @Length(1, 4000)
  message: string;

  /** Service that emitted the log; incidents are grouped per service. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  @Matches(/^[\w.-]+$/, {
    message: 'service may contain letters, digits, ".", "_" and "-" only',
  })
  service?: string;

  @IsOptional()
  @IsISO8601()
  timestamp?: string;

  /** Free-form context. A `stack` string here is used as evidence in incidents. */
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  traceId?: string;
}

export class IngestLogsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => LogEntryDto)
  logs: LogEntryDto[];
}
