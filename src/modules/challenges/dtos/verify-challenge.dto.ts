import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class VerifyChallengeDto {
  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 128) @Matches(/^[A-Za-z0-9_][A-Za-z0-9._:-]*$/)
  invitationId?: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(6, 256) @MaxLength(256)
  proof!: string;
}
