//src/common/filters/http-exception.filter.ts
import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ErrorResponseDto } from '../dtos/error-response.dto';

function errorLabel(status: number): string {
  const labels: Record<number, string> = {
    [HttpStatus.BAD_REQUEST]: 'Bad Request',
    [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
    [HttpStatus.FORBIDDEN]: 'Forbidden',
    [HttpStatus.NOT_FOUND]: 'Not Found',
    [HttpStatus.CONFLICT]: 'Conflict',
    [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Request',
    [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
    [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
  };
  return labels[status] ?? 'Request Failed';
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Something went wrong. Please try again later.';
    let error = errorLabel(status);
    let code: string | undefined;
    let responseDetails: Record<string, unknown> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object' && exceptionResponse) {
        const details = exceptionResponse as {
          message?: string | string[];
          error?: string;
          code?: string;
          details?: Record<string, unknown>;
        };
        if (Array.isArray(details.message)) message = details.message.join(' ');
        else if (details.message) message = details.message;
        else
          message = `${errorLabel(status)}. Please check your request and try again.`;
        error = details.error || errorLabel(status);
        code = details.code;
        responseDetails = details.details;
      } else {
        message = `${errorLabel(status)}. Please check your request and try again.`;
      }
    }

    const errorResponse: ErrorResponseDto = {
      statusCode: status,
      message,
      error,
      ...(code ? { code } : {}),
      ...(responseDetails ? { details: responseDetails } : {}),
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    const logMessage = `[${request.method}] ${request.url} - ${status} - ${message}`;
    if (status === HttpStatus.TOO_MANY_REQUESTS) this.logger.warn(logMessage);
    else
      this.logger.error(
        logMessage,
        exception instanceof Error ? exception.stack : '',
      );

    response.status(status).json(errorResponse);
  }
}
