import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { SeatStatus } from '@ticketing/shared';

@WebSocketGateway({ cors: { origin: '*' } })
export class SeatsGateway {
  @WebSocketServer()
  server!: Server;

  broadcastSeatUpdate(update: {
    eventId: string;
    seatId: string;
    status: SeatStatus;
    heldBy?: string;
    heldUntil?: string;
  }) {
    this.server.to(`event:${update.eventId}`).emit('seat:update', update);
  }

  @SubscribeMessage('join-event')
  handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data: { eventId: string }) {
    client.join(`event:${data.eventId}`);
    return { joined: data.eventId };
  }

  @SubscribeMessage('leave-event')
  handleLeave(@ConnectedSocket() client: Socket, @MessageBody() data: { eventId: string }) {
    client.leave(`event:${data.eventId}`);
    return { left: data.eventId };
  }
}
