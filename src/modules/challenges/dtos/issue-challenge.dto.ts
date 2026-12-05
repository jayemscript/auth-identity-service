import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, MaxLength, Matches } from 'class-validator';
import type { ChallengeMethod } from '../challenge.types';

export class IssueChallengeDto {
  @IsOptional() @IsString() @IsUUID() @MaxLength(64)
  userId?: string;

  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(320)
  email?: string;

  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(320)
  newEmail?: string;

  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsString() @Matches(/^[a-z0-9][a-z0-9_.-]{2,31}$/)
  newUsername?: string;

  @IsOptional() @IsIn(['otp', 'token'])
  method?: ChallengeMethod;
}
