import {
  Controller,
  UnauthorizedException,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { successResponse } from '../../common';
import { RequireAppCredentialOnly } from '../../common/security/app-credential-only.decorator';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { UserSessionGuard } from '../auth/guards/user-session.guard';
import { ListSessionsQueryDto } from '../auth/dtos';
import { TrustedDeviceService } from './trusted-device.service';

type TrustedDeviceRequest = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; appId: string };
};

@Controller('v1/auth/trusted-devices')
@UseGuards(ApiKeyGuard, UserSessionGuard)
@RequireAppCredentialOnly()
export class TrustedDeviceController {
  constructor(private readonly devices: TrustedDeviceService) {}

  @Get()
  async list(
    @Req() request: TrustedDeviceRequest,
    @Query() query: ListSessionsQueryDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    const data = await this.devices.list({
      ...identity,
      limit: query.limit,
      offset: query.offset,
    });
    return successResponse('Here are your currently trusted devices.', data);
  }

  @Delete(':deviceId')
  async forget(
    @Req() request: TrustedDeviceRequest,
    @Param('deviceId', new ParseUUIDPipe()) deviceId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const result = await this.devices.forget({ ...this.identity(request), deviceRecordId: deviceId });
    return successResponse(
      result.forgotten ? 'The trusted device was forgotten and its sessions were ended.' : 'No trusted device was found.',
      result,
    );
  }

  private identity(request: TrustedDeviceRequest) {
    const applicationId = request.applicationCredential?.appId;
    const userId = request.identity?.userId;
    if (!applicationId || !userId) throw new UnauthorizedException('A registered app credential and user session are required.');
    return { applicationId, userId };
  }
}
