import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterInput, LoginInput } from '@ticketing/shared';
import { UserRole as PrismaUserRole } from '../generated/prisma';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface UserPayload {
  id: string;
  email: string;
  name: string;
  role: string;
  stripeCustomerId?: string | null;
}

@Injectable()
export class AuthService {
  private stripe: Stripe;

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
  ) {
    const stripeKey = this.config.get<string>('STRIPE_SECRET_KEY');
    if (stripeKey) {
      this.stripe = new Stripe(stripeKey);
    }
  }

  async register(input: RegisterInput): Promise<{ user: UserPayload; tokens: AuthTokens }> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        name: input.name.trim(),
        role: PrismaUserRole.buyer,
      },
    });

    const tokens = await this.issueTokens(
      user.id,
      user.email,
      user.role,
      user.name,
      user.stripeCustomerId,
    );
    return { user: this.toPayload(user), tokens };
  }

  async login(input: LoginInput): Promise<{ user: UserPayload; tokens: AuthTokens }> {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.issueTokens(
      user.id,
      user.email,
      user.role,
      user.name,
      user.stripeCustomerId,
    );
    return { user: this.toPayload(user), tokens };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    let payload: { sub: string; email: string; role: string };
    try {
      payload = this.jwtService.verify(refreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: { userId: payload.sub, tokenHash },
    });

    if (!stored) {
      throw new UnauthorizedException('Refresh token expired or revoked');
    }

    if (stored.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token expired or revoked');
    }

    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (revoked.count === 0) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return this.issueTokens(
      user.id,
      user.email,
      user.role,
      user.name,
      user.stripeCustomerId,
      stored.familyId,
    );
  }

  async logout(refreshToken: string): Promise<{ loggedOut: true }> {
    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: { tokenHash },
    });
    if (stored) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { loggedOut: true };
  }

  async getUserById(id: string): Promise<UserPayload> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.toPayload(user);
  }

  async anonymizeUser(userId: string): Promise<{ anonymized: true }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          email: `deleted-${userId}@anon.local`,
          name: 'Deleted User',
          passwordHash: crypto.randomBytes(32).toString('hex'),
          stripeCustomerId: null,
        },
      }),
    ]);

    return { anonymized: true };
  }

  async updateUserRole(targetUserId: string, role: PrismaUserRole): Promise<UserPayload> {
    const existing = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: { role },
    });
    return this.toPayload(updated);
  }

  async createStripeCustomer(userId: string): Promise<{ stripeCustomerId: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.stripeCustomerId) {
      return { stripeCustomerId: user.stripeCustomerId };
    }

    if (!this.stripe) {
      const mockId = `cus_mock_${userId.slice(0, 8)}`;
      await this.prisma.user.update({
        where: { id: userId },
        data: { stripeCustomerId: mockId },
      });
      return { stripeCustomerId: mockId };
    }

    const customer = await this.stripe.customers.create({
      email: user.email,
      name: user.name,
      metadata: { userId: user.id },
    });

    await this.prisma.user.update({
      where: { id: userId },
      data: { stripeCustomerId: customer.id },
    });

    return { stripeCustomerId: customer.id };
  }

  async verifyAccessToken(token: string): Promise<UserPayload> {
    try {
      const payload = this.jwtService.verify(token, {
        secret: this.config.get<string>('JWT_SECRET'),
      });
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user) {
        throw new UnauthorizedException('User not found');
      }
      return this.toPayload(user);
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Invalid access token');
    }
  }

  private async issueTokens(
    userId: string,
    email: string,
    role: PrismaUserRole,
    name?: string,
    stripeCustomerId?: string | null,
    familyId: string = crypto.randomUUID(),
  ): Promise<AuthTokens> {
    const refreshExpires = this.config.get<string>('JWT_REFRESH_EXPIRES', '7d');
    const privateKey = this.config.get<string>('JWT_PRIVATE_KEY');
    const accessToken = this.jwtService.sign(
      {
        sub: userId,
        email,
        name,
        role,
        ...(stripeCustomerId ? { stripeCustomerId } : {}),
        jti: crypto.randomUUID(),
      },
      {
        ...(privateKey
          ? { privateKey: privateKey.replace(/\\n/g, '\n'), algorithm: 'RS256' as const }
          : { secret: this.config.get<string>('JWT_SECRET') }),
        expiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES', '15m'),
      },
    );

    const refreshToken = this.jwtService.sign(
      { sub: userId, email, role, jti: crypto.randomUUID() },
      {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshExpires,
      },
    );

    const expiresAt = new Date(Date.now() + this.parseDurationMs(refreshExpires));

    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: this.hashToken(refreshToken),
        expiresAt,
      },
    });

    return { accessToken, refreshToken };
  }

  private parseDurationMs(value: string): number {
    const match = /^(\d+)(ms|s|m|h|d)?$/.exec(value.trim());
    if (!match) return 7 * 24 * 60 * 60 * 1000;
    const amount = Number(match[1]);
    const unit = match[2] ?? 's';
    const multipliers: Record<string, number> = {
      ms: 1,
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return amount * (multipliers[unit] ?? 1000);
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private toPayload(user: {
    id: string;
    email: string;
    name: string;
    role: PrismaUserRole;
    stripeCustomerId?: string | null;
  }): UserPayload {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      stripeCustomerId: user.stripeCustomerId,
    };
  }
}
