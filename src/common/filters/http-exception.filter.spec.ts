import { ConflictException, Logger, UnauthorizedException } from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';

const logError = jest
  .spyOn(Logger.prototype, 'error')
  .mockImplementation(() => undefined);

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const request = { method: 'POST', url: '/v1/auth/login' };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => logError.mockRestore());

  it('returns a readable message and preserves a client-facing error code', () => {
    const exception = new ConflictException({
      code: 'SESSION_LIMIT_REACHED',
      message:
        'You have reached the maximum number of active sessions for this app. End another session before signing in again.',
    });

    filter.catch(exception, host as never);

    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 409,
        error: 'Conflict',
        code: 'SESSION_LIMIT_REACHED',
        message:
          'You have reached the maximum number of active sessions for this app. End another session before signing in again.',
        path: '/v1/auth/login',
      }),
    );
  });

  it('preserves the login email verification code and app-local user ID', () => {
    const userId = '7c47bd45-7ac4-4674-a667-34d53e72cd4d';
    const exception = new UnauthorizedException({
      code: 'EMAIL_VERIFICATION_REQUIRED',
      message: 'Verify your email address before signing in to this app.',
      details: { userId },
    });

    filter.catch(exception, host as never);

    expect(response.status).toHaveBeenCalledWith(401);
    const body = response.json.mock.calls[0][0];
    expect(body).toEqual({
      statusCode: 401,
      message: 'Verify your email address before signing in to this app.',
      error: 'Unauthorized',
      code: 'EMAIL_VERIFICATION_REQUIRED',
      details: { userId },
      timestamp: expect.any(String),
      path: '/v1/auth/login',
    });
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it('does not expose unexpected internal error details', () => {
    filter.catch(new Error('database password leaked'), host as never);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        message: 'Something went wrong. Please try again later.',
      }),
    );
    expect(JSON.stringify(response.json.mock.calls)).not.toContain(
      'database password leaked',
    );
  });
});
