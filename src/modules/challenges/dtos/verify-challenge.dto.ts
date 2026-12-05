import { Transform } from 'class-transformer';
import { IsString, Length, MaxLength } from 'class-validator';

export class VerifyChallengeDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(6, 256) @MaxLength(256)
  proof!: string;
}
