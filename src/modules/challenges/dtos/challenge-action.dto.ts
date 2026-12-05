import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

export class ChallengeActionDto {
  @IsString() @Length(3, 128)
  challengeId!: string;

  @IsString() @Length(32, 128)
  actionToken!: string;
}

export class PasswordResetActionDto extends ChallengeActionDto {
  @IsString() @MinLength(8) @MaxLength(128)
  newPassword!: string;
}

export class EmailChangeActionDto extends ChallengeActionDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(320)
  newEmail!: string;
}

export class UsernameChangeActionDto extends ChallengeActionDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsString() @Matches(/^[a-z0-9][a-z0-9_.-]{2,31}$/)
  newUsername!: string;
}

export class AccountRecoveryActionDto extends ChallengeActionDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(320)
  email!: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(128)
  newPassword?: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(128)
  currentPassword?: string;
}
