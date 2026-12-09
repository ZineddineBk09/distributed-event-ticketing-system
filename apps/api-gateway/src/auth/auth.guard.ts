import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { getRequestId, signInternalHeaders } from '@ticketing/shared/server';
import { IS_PUBLIC_KEY } from './public.decorator';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private http: HttpService,
    private config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing access token');
    }

    const authUrl = this.config.get<string>('AUTH_SERVICE_URL', 'http://localhost:3001');
    const requestId = getRequestId();
    try {
      const { data } = await firstValueFrom(
        this.http.get(`${authUrl}/auth/verify`, {
          timeout: 3000,
          headers: {
            Authorization: authHeader,
            ...(requestId ? { 'x-request-id': requestId } : {}),
            ...signInternalHeaders({ method: 'GET', path: '/auth/verify' }),
          },
        }),
      );
      request.user = data;
      return true;
    } catch {
      throw new UnauthorizedException('Invalid access token');
    }
  }
}
