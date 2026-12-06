import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { normalizeIp } from '@nestjs/throttler';

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function resolvedClientIp(request: Request): string {
  return normalizeIp(request.ip ?? request.socket?.remoteAddress ?? 'unknown');
}

export function requestRouteIdentity(request: Request): string {
  const routePath = request.route?.path;
  const path =
    typeof routePath === 'string'
      ? `${request.baseUrl ?? ''}${routePath}`
      : request.path;
  return `${request.method}:${path}`;
}

export function serviceIpLimitKey(request: Request): string {
  return `service:ip:${digest(resolvedClientIp(request))}`;
}

export function routeLimitKey(request: Request, appId?: string, routeOverride?: string): string {
  const ip = digest(resolvedClientIp(request));
  const route = digest(routeOverride ?? requestRouteIdentity(request));
  return appId
    ? `app:${appId}:ip:${ip}:route:${route}`
    : `ip:${ip}:route:${route}`;
}
