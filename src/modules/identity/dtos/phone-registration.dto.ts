import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class PhoneRegistrationIssueDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^\+[1-9][0-9]{7,14}$/)
  phoneNumber!: string;
}

export class PhoneRegistrationCompleteDto {
  @IsString()
  @Matches(/^otp_[0-9a-f-]{36}$/i)
  challengeId!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_.-]{2,31}$/)
  username?: string;
}
