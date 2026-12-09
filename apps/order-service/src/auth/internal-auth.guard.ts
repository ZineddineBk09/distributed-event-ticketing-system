import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { verifyInternalRequest } from '@ticketing/shared/server';

export const SKIP_INTERNAL_AUTH_KEY = 'skipInternalAuth';
export const SkipInternalAuth = () => SetMetadata(SKIP_INTERNAL_AUTH_KEY, true);

@Injectable()
export class InternalAuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_INTERNAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return true;

    const request = context.switchToHttp().getRequest();
    const path = (request.originalUrl ?? request.url ?? '').split('?')[0];
    if (path === '/health/live' || path === '/health/ready') {
      return true;
    }
    const result = verifyInternalRequest(request);
    if (!result.ok) {
      throw new UnauthorizedException(result.reason ?? 'Unauthorized internal request');
    }
    return true;
  }
}
