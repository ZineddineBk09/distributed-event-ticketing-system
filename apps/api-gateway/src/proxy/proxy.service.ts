import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { AxiosRequestConfig } from 'axios';
import { signInternalHeaders } from '@ticketing/shared/server';

@Injectable()
export class ProxyService {
  constructor(
    private http: HttpService,
    private config: ConfigService,
  ) {}

  async forward(
    service: 'auth' | 'catalog' | 'order',
    method: string,
    path: string,
    options: {
      body?: unknown;
      headers?: Record<string, string>;
      user?: { id: string; role: string; stripeCustomerId?: string | null };
    } = {},
  ) {
    const baseUrls = {
      auth: this.config.get('AUTH_SERVICE_URL', 'http://localhost:3001'),
      catalog: this.config.get('CATALOG_SERVICE_URL', 'http://localhost:3002'),
      order: this.config.get('ORDER_SERVICE_URL', 'http://localhost:3003'),
    };

    const headers: Record<string, string> = {};
    if (options.headers) {
      for (const [k, v] of Object.entries(options.headers)) {
        const lower = k.toLowerCase();
        if (!lower.startsWith('x-user-') && !lower.startsWith('x-internal-') && lower !== 'x-stripe-customer-id') {
          headers[k] = v;
        }
      }
    }

    const internalHeaders = signInternalHeaders({
      method,
      path,
      userId: options.user?.id,
      userRole: options.user?.role,
      stripeCustomerId: options.user?.stripeCustomerId,
    });
    Object.assign(headers, internalHeaders);

    const config: AxiosRequestConfig = {
      method: method as AxiosRequestConfig['method'],
      url: `${baseUrls[service]}${path}`,
      headers,
      data: options.body,
      validateStatus: () => true,
      ...(Buffer.isBuffer(options.body)
        ? { transformRequest: [(data: unknown) => data] }
        : {}),
    };

    const response = await firstValueFrom(this.http.request(config));
    return { status: response.status, data: response.data };
  }
}
