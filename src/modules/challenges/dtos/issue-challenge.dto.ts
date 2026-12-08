import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, Matches } from 'class-validator';
import type { ChallengeMethod } from '../challenge.types';

export class IssueChallengeDto {
  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 128) @Matches(/^[A-Za-z0-9_][A-Za-z0-9._:-]*$/)
  invitationId?: string;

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
