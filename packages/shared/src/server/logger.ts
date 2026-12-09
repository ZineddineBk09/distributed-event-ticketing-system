import { AsyncLocalStorage } from 'async_hooks';
import * as crypto from 'crypto';
import { LoggerService } from '@nestjs/common';

interface RequestContext {
  requestId: string;
}

const requestStorage = new AsyncLocalStorage<RequestContext>();

export function getRequestId(): string | undefined {
  return requestStorage.getStore()?.requestId;
}

export function requestContextMiddleware(
  req: { headers: Record<string, string | string[] | undefined> },
  res: { setHeader: (name: string, value: string) => void },
  next: () => void,
) {
  const raw = req.headers['x-request-id'];
  const headerId = Array.isArray(raw) ? raw[0] : raw;
  const requestId = headerId && headerId.trim().length > 0 ? headerId.trim() : crypto.randomUUID();
  res.setHeader('x-request-id', requestId);
  requestStorage.run({ requestId }, next);
}

export class JsonLoggerService implements LoggerService {
  constructor(private readonly serviceName: string) {}

  log(message: unknown, context?: string) {
    this.write('info', message, context);
  }

  error(message: unknown, trace?: string, context?: string) {
    this.write('error', message, context, trace);
  }

  warn(message: unknown, context?: string) {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string) {
    if (process.env.LOG_LEVEL === 'debug') {
      this.write('debug', message, context);
    }
  }

  verbose(message: unknown, context?: string) {
    if (process.env.LOG_LEVEL === 'debug' || process.env.LOG_LEVEL === 'verbose') {
      this.write('verbose', message, context);
    }
  }

  private write(level: string, message: unknown, context?: string, trace?: string) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: this.serviceName,
      ...(getRequestId() ? { requestId: getRequestId() } : {}),
      ...(context ? { context } : {}),
      message: typeof message === 'string' ? message : JSON.stringify(message),
      ...(trace ? { trace } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  }
}
