import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;

export class PasswordlessIssueRequestDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(320)
  email!: string;

  @IsOptional() @IsString() @Matches(DEVICE_ID_PATTERN)
  deviceId?: string;
}

export class PasswordlessProofRequestDto {
  @IsString() @MinLength(1) @MaxLength(256)
  proof!: string;

  @IsOptional() @IsString() @Matches(DEVICE_ID_PATTERN)
  deviceId?: string;
}

export class PasswordlessCompleteRequestDto {
  @IsString() @MinLength(32) @MaxLength(256)
  actionToken!: string;

  @IsOptional() @IsString() @Matches(DEVICE_ID_PATTERN)
  deviceId?: string;
}

export class DeviceVerificationRequestDto {
  @IsString() @MinLength(1) @MaxLength(320)
  identifier!: string;

  @IsString() @MinLength(1) @MaxLength(128)
  password!: string;

  @IsString() @Matches(DEVICE_ID_PATTERN)
  deviceId!: string;

  @IsOptional() @IsIn(['otp', 'token'])
  method?: 'otp' | 'token';
}

export class DeviceVerificationProofRequestDto {
  @IsString() @MinLength(1) @MaxLength(256)
  proof!: string;

  @IsString() @Matches(DEVICE_ID_PATTERN)
  deviceId!: string;
}

export class DeviceVerificationCompleteRequestDto {
  @IsString() @MinLength(32) @MaxLength(256)
  actionToken!: string;

  @IsString() @Matches(DEVICE_ID_PATTERN)
  deviceId!: string;
}
