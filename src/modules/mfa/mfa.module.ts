import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { SecurityModule } from '../security/security.module';
import { RateLimiterModule } from '../rate-limiter/rate-limiter.module';
import { MfaCryptographyService } from './mfa-cryptography.service';
import { MfaFactorService } from './mfa-factor.service';
import { MfaPhoneService } from './mfa-phone.service';
import { MfaPasskeyService } from './mfa-passkey.service';
import { TrustedDeviceService } from './trusted-device.service';

@Module({
  imports: [SecurityModule, EventsModule, RateLimiterModule],
  providers: [
    MfaCryptographyService,
    MfaFactorService,
    MfaPhoneService,
    MfaPasskeyService,
    TrustedDeviceService,
  ],
  exports: [
    MfaCryptographyService,
    MfaFactorService,
    MfaPhoneService,
    MfaPasskeyService,
    TrustedDeviceService,
  ],
})
export class MfaModule {}
