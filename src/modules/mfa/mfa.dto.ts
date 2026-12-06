import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class TotpEnrollRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class TotpConfirmRequestDto {
  @IsString()
  @Matches(/^[0-9a-f-]{36}$/i)
  enrollmentId!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class MfaPasswordRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class MfaCompleteRequestDto {
  @IsString()
  @MinLength(32)
  pendingToken!: string;

  @IsIn(['totp', 'backup-code', 'sms', 'passkey'])
  method!: 'totp' | 'backup-code' | 'sms' | 'passkey';

  @IsOptional()
  @IsString()
  @MaxLength(128)
  code?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f-]{36}$/i)
  challengeId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{22,128}$/)
  deviceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  ceremonyId?: string;

  @IsOptional()
  @IsObject()
  assertion?: Record<string, unknown>;
}

export class SmsEnrollRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/)
  phoneNumber!: string;
}

export class SmsConfirmRequestDto {
  @IsString()
  @Matches(/^[0-9a-f-]{36}$/i)
  enrollmentId!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class SmsIssueRequestDto {
  @IsString()
  @MinLength(32)
  pendingToken!: string;
}

export class PasskeyEnrollConfirmRequestDto {
  @IsString()
  @Matches(/^[0-9a-f-]{36}$/i)
  ceremonyId!: string;

  @IsObject()
  response!: Record<string, unknown>;
}

export class PasskeyOptionsRequestDto {
  @IsString()
  @MinLength(32)
  pendingToken!: string;
}

