import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { AxiosError, AxiosRequestConfig } from 'axios';
import { getRequestId, signInternalHeaders } from '@ticketing/shared/server';

@Injectable()
export class ProxyService {
  private readonly logger = new Logger(ProxyService.name);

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

    const requestId = getRequestId();
    if (requestId) {
      headers['x-request-id'] = requestId;
    }

    const internalHeaders = signInternalHeaders({
      method,
      path,
      userId: options.user?.id,
      userRole: options.user?.role,
      stripeCustomerId: options.user?.stripeCustomerId,
    });
    Object.assign(headers, internalHeaders);

    const timeoutMs = Number(this.config.get('PROXY_TIMEOUT_MS', 5000)) || 5000;

    const config: AxiosRequestConfig = {
      method: method as AxiosRequestConfig['method'],
      url: `${baseUrls[service]}${path}`,
      headers,
      data: options.body,
      timeout: timeoutMs,
      validateStatus: () => true,
      ...(Buffer.isBuffer(options.body)
        ? { transformRequest: [(data: unknown) => data] }
        : {}),
    };

    try {
      const response = await firstValueFrom(this.http.request(config));
      return { status: response.status, data: response.data };
    } catch (err) {
      const axiosErr = err as AxiosError;
      const isTimeout = axiosErr.code === 'ECONNABORTED' || axiosErr.code === 'ETIMEDOUT';
      this.logger.error(
        `Upstream ${service} error on ${method} ${path}: ${axiosErr.message}`,
      );
      return {
        status: isTimeout ? 504 : 502,
        data: {
          statusCode: isTimeout ? 504 : 502,
          message: isTimeout ? `${service} service timed out` : `${service} service unavailable`,
        },
      };
    }
  }
}
