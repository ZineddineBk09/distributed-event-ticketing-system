import {
  Body,
  Controller,
  Delete,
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
  RegisterInput,
  LoginInput,
  UpdateUserRoleInput,
} from '@ticketing/shared';
import { ZodValidationPipe } from '@ticketing/shared/server';
import { UserRole as PrismaUserRole } from '../generated/prisma';

@Controller()
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('auth/register')
  register(@Body(new ZodValidationPipe(registerSchema)) input: RegisterInput) {
    return this.authService.register(input);
  }

  @Post('auth/login')
  login(@Body(new ZodValidationPipe(loginSchema)) input: LoginInput) {
    return this.authService.login(input);
  }

  @Post('auth/refresh')
  refresh(@Body(new ZodValidationPipe(refreshTokenSchema)) body: { refreshToken: string }) {
    return this.authService.refresh(body.refreshToken);
  }

  @Post('auth/logout')
  logout(@Body(new ZodValidationPipe(refreshTokenSchema)) body: { refreshToken: string }) {
    return this.authService.logout(body.refreshToken);
  }

  @Get('users/me')
  getMe(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('Not authenticated');
    }
    return this.authService.getUserById(userId);
  }

  @Delete('users/me')
  deleteMe(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('Not authenticated');
    }
    return this.authService.anonymizeUser(userId);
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
    @Body(new ZodValidationPipe(updateUserRoleSchema)) body: UpdateUserRoleInput,
  ) {
    if (callerRole !== 'admin') {
      throw new ForbiddenException('Admin access required');
    }
    return this.authService.updateUserRole(targetUserId, body.role as PrismaUserRole);
  }
}
