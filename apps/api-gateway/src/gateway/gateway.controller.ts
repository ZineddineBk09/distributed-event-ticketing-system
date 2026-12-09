import {
  All,
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Post,
  Patch,
  Query,
  RawBodyRequest,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { verifyJwtToken } from '@ticketing/shared/server';
import { ProxyService } from '../proxy/proxy.service';
import { AuthGuard } from '../auth/auth.guard';
import { Public } from '../auth/public.decorator';

interface AuthedRequest extends Request {
  user?: {
    id: string;
    email: string;
    name: string;
    role: string;
    stripeCustomerId?: string | null;
  };
}

@Controller()
@UseGuards(AuthGuard)
export class GatewayController {
  constructor(private proxy: ProxyService) {}

  private send(res: Response, result: { status: number; data: unknown }) {
    return res.status(result.status).json(result.data);
  }

  @Public()
  @Get('health/live')
  live() {
    return { status: 'ok', service: 'api-gateway' };
  }

  @Public()
  @Get('health/ready')
  async ready(@Res() res: Response) {
    const [auth, catalog, order] = await Promise.all([
      this.proxy.forward('auth', 'GET', '/health/ready'),
      this.proxy.forward('catalog', 'GET', '/health/ready'),
      this.proxy.forward('order', 'GET', '/health/ready'),
    ]);
    const allUp = auth.status === 200 && catalog.status === 200 && order.status === 200;
    return res.status(allUp ? 200 : 503).json({
      status: allUp ? 'ready' : 'degraded',
      services: {
        auth: auth.status === 200 ? 'up' : 'down',
        catalog: catalog.status === 200 ? 'up' : 'down',
        order: order.status === 200 ? 'up' : 'down',
      },
    });
  }

  @Public()
  @Post('auth/register')
  async register(@Body() body: unknown, @Res() res: Response) {
    return this.send(res, await this.proxy.forward('auth', 'POST', '/auth/register', { body }));
  }

  @Public()
  @Post('auth/login')
  async login(@Body() body: unknown, @Res() res: Response) {
    return this.send(res, await this.proxy.forward('auth', 'POST', '/auth/login', { body }));
  }

  @Public()
  @Post('auth/refresh')
  async refresh(@Body() body: unknown, @Res() res: Response) {
    return this.send(res, await this.proxy.forward('auth', 'POST', '/auth/refresh', { body }));
  }

  @Public()
  @Post('auth/logout')
  async logout(@Body() body: unknown, @Res() res: Response) {
    return this.send(res, await this.proxy.forward('auth', 'POST', '/auth/logout', { body }));
  }

  @Get('users/me')
  async getMe(@Req() req: AuthedRequest, @Res() res: Response) {
    return this.send(
      res,
      await this.proxy.forward('auth', 'GET', '/users/me', { user: req.user }),
    );
  }

  @Delete('users/me')
  async deleteMe(@Req() req: AuthedRequest, @Res() res: Response) {
    return this.send(
      res,
      await this.proxy.forward('auth', 'DELETE', '/users/me', { user: req.user }),
    );
  }

  @Post('users/me/stripe-customer')
  async stripeCustomer(@Req() req: AuthedRequest, @Res() res: Response) {
    const result = await this.proxy.forward('auth', 'POST', '/users/me/stripe-customer', {
      user: req.user,
    });
    if (result.status === 200 || result.status === 201) {
      req.user = { ...req.user!, ...(result.data as object) };
    }
    return this.send(res, result);
  }

  @Patch('admin/users/:id/role')
  async updateUserRole(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    if (req.user?.role !== 'admin') {
      throw new ForbiddenException('Admin access required');
    }
    return this.send(
      res,
      await this.proxy.forward('auth', 'PATCH', `/admin/users/${id}/role`, {
        body,
        user: req.user,
      }),
    );
  }

  private parseOptionalUser(authHeader?: string): { id: string; role: string } | undefined {
    if (authHeader?.startsWith('Bearer ')) {
      const payload = verifyJwtToken(authHeader.slice(7), {
        secret: process.env.JWT_SECRET,
        publicKey: process.env.JWT_PUBLIC_KEY?.replace(/\\n/g, '\n'),
      });
      if (payload?.sub) {
        return { id: payload.sub, role: String(payload.role ?? 'buyer') };
      }
    }
    return undefined;
  }

  @Public()
  @Get('events')
  async listEvents(
    @Query('page') page: string | undefined,
    @Query('limit') limit: string | undefined,
    @Res() res: Response,
  ) {
    const qs = new URLSearchParams();
    if (page) qs.set('page', page);
    if (limit) qs.set('limit', limit);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.send(res, await this.proxy.forward('catalog', 'GET', `/events${suffix}`));
  }

  @Public()
  @Get('events/:id')
  async getEvent(
    @Param('id') id: string,
    @Headers('authorization') authHeader: string | undefined,
    @Res() res: Response,
  ) {
    return this.send(
      res,
      await this.proxy.forward('catalog', 'GET', `/events/${id}`, {
        user: this.parseOptionalUser(authHeader),
      }),
    );
  }

  private assertOrganizerRole(user?: { role: string }) {
    if (user?.role !== 'organizer' && user?.role !== 'admin') {
      throw new ForbiddenException('Organizer or admin access required');
    }
  }

  @Get('organizer/events')
  async organizerEvents(@Req() req: AuthedRequest, @Res() res: Response) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('catalog', 'GET', '/organizer/events', { user: req.user }),
    );
  }

  @Get('organizer/events/:id')
  async getOrganizerEvent(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('catalog', 'GET', `/organizer/events/${id}`, { user: req.user }),
    );
  }

  @Post('organizer/events')
  async createEvent(@Req() req: AuthedRequest, @Body() body: unknown, @Res() res: Response) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('catalog', 'POST', '/organizer/events', { body, user: req.user }),
    );
  }

  @Patch('organizer/events/:id')
  async updateEvent(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('catalog', 'PATCH', `/organizer/events/${id}`, {
        body,
        user: req.user,
      }),
    );
  }

  @Patch('organizer/events/:id/seat-map')
  async updateSeatMap(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('catalog', 'PATCH', `/organizer/events/${id}/seat-map`, {
        body,
        user: req.user,
      }),
    );
  }

  @Post('events/:id/publish')
  async publishEvent(@Req() req: AuthedRequest, @Param('id') id: string, @Res() res: Response) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('catalog', 'POST', `/events/${id}/publish`, { user: req.user }),
    );
  }

  @Post('events/:id/archive')
  async archiveEvent(@Req() req: AuthedRequest, @Param('id') id: string, @Res() res: Response) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('catalog', 'POST', `/events/${id}/archive`, { user: req.user }),
    );
  }

  @Public()
  @Get('events/:eventId/seats')
  async getSeats(
    @Param('eventId') eventId: string,
    @Headers('authorization') authHeader: string | undefined,
    @Res() res: Response,
  ) {
    const optionalUser = this.parseOptionalUser(authHeader);
    return this.send(
      res,
      await this.proxy.forward('order', 'GET', `/inventory/events/${eventId}/seats`, {
        user: optionalUser,
      }),
    );
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('events/:eventId/seats/:seatId/hold')
  async holdSeat(
    @Req() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Param('seatId') seatId: string,
    @Res() res: Response,
  ) {
    return this.send(
      res,
      await this.proxy.forward('order', 'POST', `/events/${eventId}/seats/${seatId}/hold`, {
        user: req.user,
      }),
    );
  }

  @Post('events/:eventId/seats/:seatId/release')
  async releaseSeat(
    @Req() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Param('seatId') seatId: string,
    @Res() res: Response,
  ) {
    return this.send(
      res,
      await this.proxy.forward('order', 'POST', `/events/${eventId}/seats/${seatId}/release`, {
        user: req.user,
      }),
    );
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('checkout')
  async checkout(
    @Req() req: AuthedRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res() res: Response,
  ) {
    let user = req.user;
    if (user && !user.stripeCustomerId) {
      const me = await this.proxy.forward('auth', 'GET', '/users/me', { user });
      if (me.status === 200 && (me.data as { stripeCustomerId?: string | null })?.stripeCustomerId) {
        user = {
          ...user,
          stripeCustomerId: (me.data as { stripeCustomerId?: string | null }).stripeCustomerId,
        };
      }
    }
    const result = await this.proxy.forward('order', 'POST', '/checkout', {
      body,
      user,
      ...(idempotencyKey ? { headers: { 'idempotency-key': idempotencyKey } } : {}),
    });
    return res.status(result.status === 200 ? 202 : result.status).json(result.data);
  }

  @Post('organizer/promo-codes')
  async createPromoCode(@Req() req: AuthedRequest, @Body() body: unknown, @Res() res: Response) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('order', 'POST', '/organizer/promo-codes', {
        body,
        user: req.user,
      }),
    );
  }

  @Post('checkin/verify')
  async verifyCheckin(@Req() req: AuthedRequest, @Body() body: unknown, @Res() res: Response) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('order', 'POST', '/checkin/verify', {
        body,
        user: req.user,
      }),
    );
  }

  @Get('checkout/:jobId')
  async checkoutStatus(
    @Req() req: AuthedRequest,
    @Param('jobId') jobId: string,
    @Res() res: Response,
  ) {
    return this.send(
      res,
      await this.proxy.forward('order', 'GET', `/checkout/${jobId}`, { user: req.user }),
    );
  }

  @Get('orders')
  async orders(@Req() req: AuthedRequest, @Res() res: Response) {
    return this.send(res, await this.proxy.forward('order', 'GET', '/orders', { user: req.user }));
  }

  @Post('orders/:id/cancel')
  async cancelOrder(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    return this.send(
      res,
      await this.proxy.forward('order', 'POST', `/orders/${id}/cancel`, { user: req.user }),
    );
  }

  @Post('events/:eventId/waitlist')
  async joinWaitlist(
    @Req() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ) {
    return this.send(
      res,
      await this.proxy.forward('order', 'POST', `/events/${eventId}/waitlist`, {
        body: { email: body?.email ?? req.user?.email },
        user: req.user,
      }),
    );
  }

  @Get('tickets/me')
  async myTickets(@Req() req: AuthedRequest, @Res() res: Response) {
    return this.send(
      res,
      await this.proxy.forward('order', 'GET', '/tickets/me', { user: req.user }),
    );
  }

  @Post('tickets/:id/transfer')
  async transferTicket(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    return this.send(
      res,
      await this.proxy.forward('order', 'POST', `/tickets/${id}/transfer`, {
        body,
        user: req.user,
      }),
    );
  }

  @Get('organizer/events/:eventId/analytics')
  async eventAnalytics(
    @Req() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Res() res: Response,
  ) {
    this.assertOrganizerRole(req.user);
    return this.send(
      res,
      await this.proxy.forward('order', 'GET', `/organizer/events/${eventId}/analytics`, {
        user: req.user,
      }),
    );
  }

  @Get('organizer/events/:eventId/attendees.csv')
  async attendeesCsv(
    @Req() req: AuthedRequest,
    @Param('eventId') eventId: string,
    @Res() res: Response,
  ) {
    this.assertOrganizerRole(req.user);
    const result = await this.proxy.forward(
      'order',
      'GET',
      `/organizer/events/${eventId}/attendees.csv`,
      { user: req.user },
    );
    if (result.status === 200) {
      return res
        .status(200)
        .type('text/csv; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="attendees-${eventId}.csv"`)
        .send(result.data);
    }
    return this.send(res, result);
  }

  @Public()
  @All('stripe/webhook')
  async stripeWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Res() res: Response,
    @Headers() headers: Record<string, string>,
  ) {
    if (!req.rawBody) {
      throw new BadRequestException('Missing raw webhook payload');
    }
    const result = await this.proxy.forward('order', 'POST', '/stripe/webhook', {
      body: req.rawBody,
      headers: {
        'stripe-signature': headers['stripe-signature'] ?? '',
        'content-type': headers['content-type'] ?? 'application/json',
      },
    });
    return this.send(res, result);
  }
}
