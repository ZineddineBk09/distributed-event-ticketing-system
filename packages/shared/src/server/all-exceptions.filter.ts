import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ZodError } from 'zod';

interface ErrorBody {
  statusCode: number;
  message: string | string[];
  errors?: Array<{ path: string; message: string }>;
  timestamp: string;
  path?: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();
    const path = request?.originalUrl ?? request?.url;
    const timestamp = new Date().toISOString();

    const mapped = this.mapException(exception, timestamp, path);
    if (mapped.statusCode >= 500) {
      this.logger.error(
        `Unhandled error on ${request?.method ?? 'HTTP'} ${path ?? ''}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(mapped.statusCode).json(mapped);
  }

  private mapException(exception: unknown, timestamp: string, path?: string): ErrorBody {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const resp = exception.getResponse();
      if (typeof resp === 'object' && resp !== null) {
        const obj = resp as Record<string, unknown>;
        return {
          statusCode,
          message: (obj.message as string | string[]) ?? exception.message,
          ...(obj.errors ? { errors: obj.errors as ErrorBody['errors'] } : {}),
          timestamp,
          path,
        };
      }
      return { statusCode, message: String(resp), timestamp, path };
    }

    if (exception instanceof ZodError || (exception as { name?: string })?.name === 'ZodError') {
      const zodErr = exception as ZodError;
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'Validation failed',
        errors: zodErr.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
        timestamp,
        path,
      };
    }

    const named = exception as { name?: string; code?: string; message?: string };

    if (named?.name === 'CastError') {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'Invalid identifier format',
        timestamp,
        path,
      };
    }

    if (named?.name === 'ValidationError') {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: named.message || 'Validation failed',
        timestamp,
        path,
      };
    }

    if (named?.code === 'P2002') {
      return {
        statusCode: HttpStatus.CONFLICT,
        message: 'Resource already exists',
        timestamp,
        path,
      };
    }

    if (named?.code === 'P2025') {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        message: 'Resource not found',
        timestamp,
        path,
      };
    }

    if (named?.code === 'P2003' || named?.code === 'P2023') {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'Invalid reference or identifier',
        timestamp,
        path,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
      timestamp,
      path,
    };
  }
}
