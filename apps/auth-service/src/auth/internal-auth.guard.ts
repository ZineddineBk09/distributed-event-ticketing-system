import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { verifyInternalRequest } from '@ticketing/shared/server';

@Injectable()
export class InternalAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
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
