import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { SeatStatus } from '@ticketing/shared';
import { getCorsOrigins, verifyJwtHs256 } from '@ticketing/shared/server';

const EVENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

@WebSocketGateway({
  cors: {
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      try {
        const allowed = getCorsOrigins();
        if (!origin || allowed.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'), false);
        }
      } catch (err) {
        callback(err as Error, false);
      }
    },
    credentials: true,
  },
})
export class SeatsGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  handleConnection(client: Socket) {
    const token =
      (client.handshake.auth?.token as string | undefined) ??
      (typeof client.handshake.headers?.authorization === 'string' &&
      client.handshake.headers.authorization.startsWith('Bearer ')
        ? client.handshake.headers.authorization.slice(7)
        : undefined);

    const secret = process.env.JWT_SECRET;
    if (token && secret) {
      const payload = verifyJwtHs256(token, secret);
      if (payload?.sub) {
        client.data.userId = payload.sub;
        client.join(`user:${payload.sub}`);
      }
    }
  }

  broadcastSeatUpdate(update: {
    eventId: string;
    seatId: string;
    status: SeatStatus;
    heldBy?: string;
    heldUntil?: string;
  }) {
    const publicPayload = {
      eventId: update.eventId,
      seatId: update.seatId,
      status: update.status,
      heldUntil: update.heldUntil,
    };
    this.server.to(`event:${update.eventId}`).emit('seat:update', publicPayload);

    if (update.heldBy) {
      this.server.to(`user:${update.heldBy}`).emit('seat:update', {
        ...publicPayload,
        isHeldByMe: true,
        heldBy: update.heldBy,
      });
    }
  }

  @SubscribeMessage('join-event')
  handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data: { eventId?: string }) {
    if (!data?.eventId || !EVENT_ID_PATTERN.test(data.eventId)) {
      return { error: 'Invalid eventId' };
    }
    client.join(`event:${data.eventId}`);
    return { joined: data.eventId };
  }

  @SubscribeMessage('leave-event')
  handleLeave(@ConnectedSocket() client: Socket, @MessageBody() data: { eventId?: string }) {
    if (!data?.eventId || !EVENT_ID_PATTERN.test(data.eventId)) {
      return { error: 'Invalid eventId' };
    }
    client.leave(`event:${data.eventId}`);
    return { left: data.eventId };
  }
}
