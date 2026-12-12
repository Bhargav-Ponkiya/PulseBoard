import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CommitFileDto {
  @IsString()
  @Length(1, 300)
  filename: string;

  @IsIn(['added', 'modified', 'removed', 'renamed'])
  status: string;

  @IsInt()
  @Min(0)
  @Max(100000)
  additions: number;

  @IsInt()
  @Min(0)
  @Max(100000)
  deletions: number;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  patch?: string;
}

export class CommitDto {
  @Matches(/^[0-9a-f]{7,40}$/i, { message: 'sha must be a hex commit id' })
  sha: string;

  @IsString()
  @Length(1, 1000)
  message: string;

  @IsString()
  @Length(1, 200)
  author: string;

  @IsISO8601()
  committedAt: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  branch?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CommitFileDto)
  files?: CommitFileDto[];
}

/** For CI pipelines that are not on GitHub: report deployed commits directly. */
export class IngestCommitsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CommitDto)
  commits: CommitDto[];
}
