import { Controller, Get, Headers, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('orders')
export class OrdersController {
  constructor(private prisma: PrismaService) {}

  @Get()
  findUserOrders(@Headers('x-user-id') userId?: string) {
    if (!userId) throw new UnauthorizedException('Not authenticated');
    return this.prisma.order.findMany({
      where: { userId },
      include: { items: true, tickets: true },
      orderBy: { createdAt: 'desc' },
    });
  }
}
