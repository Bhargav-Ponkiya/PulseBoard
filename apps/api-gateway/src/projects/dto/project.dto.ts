import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateProjectDto {
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  name: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null && v !== '')
  @Matches(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, {
    message: 'Use the owner/repository format, e.g. acme/checkout',
  })
  githubRepo?: string | null;
}

export class UpdateProjectDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null && v !== '')
  @Matches(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, {
    message: 'Use the owner/repository format, e.g. acme/checkout',
  })
  githubRepo?: string | null;

  /** Errors from one service within the window that open an incident. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  alertErrorThreshold?: number;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(3600)
  alertWindowSeconds?: number;
}
