import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { AxiosRequestConfig } from 'axios';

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

    const headers: Record<string, string> = { ...options.headers };
    if (options.user) {
      headers['x-user-id'] = options.user.id;
      headers['x-user-role'] = options.user.role;
      if (options.user.stripeCustomerId) {
        headers['x-stripe-customer-id'] = options.user.stripeCustomerId;
      }
    }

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
