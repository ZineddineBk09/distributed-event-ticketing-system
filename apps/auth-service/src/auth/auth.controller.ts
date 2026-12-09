import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  updateUserRoleSchema,
} from '@ticketing/shared';
import { UserRole as PrismaUserRole } from '../generated/prisma';

@Controller()
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('auth/register')
  register(@Body() body: unknown) {
    const input = registerSchema.parse(body);
    return this.authService.register(input);
  }

  @Post('auth/login')
  login(@Body() body: unknown) {
    const input = loginSchema.parse(body);
    return this.authService.login(input);
  }

  @Post('auth/refresh')
  refresh(@Body() body: unknown) {
    const { refreshToken } = refreshTokenSchema.parse(body);
    return this.authService.refresh(refreshToken);
  }

  @Get('users/me')
  getMe(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('Not authenticated');
    }
    return this.authService.getUserById(userId);
  }

  @Post('users/me/stripe-customer')
  createStripeCustomer(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('Not authenticated');
    }
    return this.authService.createStripeCustomer(userId);
  }

  @Get('auth/verify')
  async verify(@Headers('authorization') authHeader?: string) {
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing token');
    }
    const token = authHeader.slice(7);
    return this.authService.verifyAccessToken(token);
  }

  @Patch('admin/users/:id/role')
  updateUserRole(
    @Headers('x-user-role') callerRole: string | undefined,
    @Param('id') targetUserId: string,
    @Body() body: unknown,
  ) {
    if (callerRole !== 'admin') {
      throw new ForbiddenException('Admin access required');
    }
    const { role } = updateUserRoleSchema.parse(body);
    return this.authService.updateUserRole(targetUserId, role as PrismaUserRole);
  }
}
