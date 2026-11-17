type ApiSuccess = { data: unknown; message?: string };
type ApiFailure = { error: { code: string; message: string; details?: unknown } };

const errorCodes: Record<number, string> = {
  400: 'INVALID_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'INVALID_REQUEST',
  429: 'TOO_MANY_REQUESTS',
  500: 'INTERNAL_ERROR',
  501: 'NOT_IMPLEMENTED',
  503: 'SERVICE_UNAVAILABLE',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeApiResponse(
  statusCode: number,
  payload: unknown,
): { statusCode: number; body: ApiSuccess | ApiFailure } {
  if (statusCode >= 400) {
    const source = isRecord(payload)
      ? payload
      : typeof payload === 'string'
        ? { message: payload }
        : {};
    const nestedError = isRecord(source.error) ? source.error : undefined;
    const message = nestedError?.message ?? source.message;
    const details = nestedError?.details ?? source.details ?? source.errors;
    const error: ApiFailure['error'] = {
      code: typeof nestedError?.code === 'string'
        ? nestedError.code
        : typeof source.code === 'string'
          ? source.code
          : Object.hasOwn(source, 'errors') && statusCode === 400
            ? 'VALIDATION_ERROR'
            : errorCodes[statusCode] ?? 'REQUEST_FAILED',
      message: typeof message === 'string' ? message : 'Yêu cầu không thành công.',
      ...(details === undefined ? {} : { details }),
    };
    return { statusCode, body: { error } };
  }

  if (statusCode === 204) {
    return { statusCode: 200, body: { data: null } };
  }

  if (isRecord(payload) && Object.hasOwn(payload, 'data')
    && Object.keys(payload).every(key => key === 'data' || key === 'message')) {
    return {
      statusCode,
      body: {
        data: payload.data,
        ...(typeof payload.message === 'string' ? { message: payload.message } : {}),
      },
    };
  }

  const message = isRecord(payload) && typeof payload.message === 'string'
    ? payload.message
    : undefined;
  return {
    statusCode,
    body: {
      data: message === undefined ? payload : null,
      ...(message === undefined ? {} : { message }),
    },
  };
}
