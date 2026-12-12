import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const lower = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(lower)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email: string;

  @IsString()
  @Length(10, 128, { message: 'Use at least 10 characters' })
  @Matches(/[A-Za-z]/, { message: 'Include at least one letter' })
  @Matches(/\d/, { message: 'Include at least one number' })
  password: string;

  @Transform(trim)
  @IsString()
  @Length(1, 100)
  name: string;
}

export class LoginDto {
  @Transform(lower)
  @IsEmail()
  email: string;

  @IsString()
  @Length(1, 128)
  password: string;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}

export class UpdateProfileDto {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  name: string;
}

export class ChangePasswordDto {
  @IsString()
  @Length(1, 128)
  currentPassword: string;

  @IsString()
  @Length(10, 128, { message: 'Use at least 10 characters' })
  @Matches(/[A-Za-z]/, { message: 'Include at least one letter' })
  @Matches(/\d/, { message: 'Include at least one number' })
  newPassword: string;
}
