import { Body, Controller, Get, Headers, Param, Post, UnauthorizedException } from '@nestjs/common';
import { CheckoutService } from './checkout.service';
import { checkoutSchema } from '@ticketing/shared';

@Controller()
export class CheckoutController {
  constructor(private checkoutService: CheckoutService) {}

  @Post('checkout')
  checkout(
    @Headers('x-user-id') userId: string | undefined,
    @Headers('x-stripe-customer-id') stripeCustomerId: string | undefined,
    @Body() body: unknown,
  ) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    const input = checkoutSchema.parse(body);
    return this.checkoutService.enqueueCheckout(userId, input, stripeCustomerId);
  }

  @Get('checkout/:jobId')
  getJob(@Headers('x-user-id') userId: string | undefined, @Param('jobId') jobId: string) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.checkoutService.getJobStatus(jobId, userId);
  }
}
