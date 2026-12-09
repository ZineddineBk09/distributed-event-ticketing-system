import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { verifyJwtToken } from '@ticketing/shared/server';
import { IS_PUBLIC_KEY } from './public.decorator';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private config: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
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

    const token = authHeader.slice(7);
    const payload = verifyJwtToken(token, {
      secret: this.config.get<string>('JWT_SECRET'),
      publicKey: this.config.get<string>('JWT_PUBLIC_KEY')?.replace(/\\n/g, '\n'),
    });

    if (!payload) {
      throw new UnauthorizedException('Invalid access token');
    }

    request.user = {
      id: payload.sub,
      email: payload.email ?? '',
      name: payload.name ?? '',
      role: payload.role ?? 'buyer',
      stripeCustomerId: payload.stripeCustomerId ?? null,
    };
    return true;
  }
}
