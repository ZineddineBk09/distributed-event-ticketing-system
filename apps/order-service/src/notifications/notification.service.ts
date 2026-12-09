import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface NotificationPayload {
  type: 'order.confirmed' | 'order.refunded' | 'waitlist.available' | 'ticket.transferred';
  recipientUserId: string;
  recipientEmail?: string;
  data: Record<string, unknown>;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(private readonly config: ConfigService) {}

  async send(payload: NotificationPayload): Promise<void> {
    const webhookUrl = this.config.get<string>('NOTIFICATION_WEBHOOK_URL');
    if (webhookUrl) {
      try {
        await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            timestamp: new Date().toISOString(),
          }),
          signal: AbortSignal.timeout(3000),
        });
      } catch (err) {
        this.logger.warn(
          `Failed to dispatch ${payload.type} webhook: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return;
    }

    this.logger.log(
      `[Notification] ${payload.type} -> user=${payload.recipientUserId} ${JSON.stringify(payload.data)}`,
    );
  }
}
