export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_TOO_LARGE_MESSAGE = 'Kích thước ảnh không được vượt quá 2MB';
export const AVATAR_INVALID_FORMAT_MESSAGE =
  'Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP.';

export type SupportedAvatarMime = 'image/jpeg' | 'image/png' | 'image/webp';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALLOWED_MIME = new Set<string>(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export class AvatarValidationError extends Error {
  constructor(
    public readonly statusCode: 400,
    message: string,
  ) {
    super(message);
    this.name = 'AvatarValidationError';
  }
}

export function detectImageMime(buffer: Buffer): SupportedAvatarMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (
    buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function extractMultipartFile(
  contentType: string,
  rawBody: Buffer,
): { buffer: Buffer; declaredMime?: string } {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) {
    throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
  }
  const boundary = boundaryMatch[1] ?? boundaryMatch[2];
  const marker = Buffer.from(`--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');

  let pos = rawBody.indexOf(marker);
  while (pos !== -1) {
    const partStart = pos + marker.length;
    if (rawBody.subarray(partStart, partStart + 2).equals(Buffer.from('--'))) break;

    const lineBreak = rawBody.indexOf('\r\n', partStart);
    if (lineBreak === -1) break;

    const headerEnd = rawBody.indexOf(headerSep, lineBreak + 2);
    if (headerEnd === -1) break;

    const headersText = rawBody.subarray(lineBreak + 2, headerEnd).toString('utf8');
    const bodyStart = headerEnd + headerSep.length;
    const nextBoundary = rawBody.indexOf(marker, bodyStart);
    if (nextBoundary === -1) break;

    // Strip trailing CRLF before the next boundary marker.
    const bodyEnd = rawBody.subarray(nextBoundary - 2, nextBoundary).equals(Buffer.from('\r\n'))
      ? nextBoundary - 2
      : nextBoundary;

    if (/filename="/i.test(headersText) || /name="(?:avatar|file)"/i.test(headersText)) {
      const typeMatch = headersText.match(/content-type:\s*([^\r\n;]+)/i);
      return {
        buffer: rawBody.subarray(bodyStart, bodyEnd),
        declaredMime: typeMatch?.[1]?.trim().toLowerCase(),
      };
    }

    pos = nextBoundary;
  }

  throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
}

export function extractJsonAvatar(body: unknown): { buffer: Buffer; declaredMime?: string } {
  if (!body || typeof body !== 'object') {
    throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
  }
  const record = body as Record<string, unknown>;
  const raw = typeof record.avatar === 'string'
    ? record.avatar
    : typeof record.dataUrl === 'string'
      ? record.dataUrl
      : typeof record.dataBase64 === 'string'
        ? record.dataBase64
        : null;

  if (!raw || !raw.trim()) {
    throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
  }

  const trimmed = raw.trim();
  const dataUrlMatch = trimmed.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (dataUrlMatch) {
    const declaredMime = dataUrlMatch[1].trim().toLowerCase();
    return {
      buffer: Buffer.from(dataUrlMatch[2], 'base64'),
      declaredMime,
    };
  }

  const declaredMime = typeof record.mimeType === 'string' ? record.mimeType.trim().toLowerCase() : undefined;
  if (!/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
  }
  return {
    buffer: Buffer.from(trimmed, 'base64'),
    declaredMime,
  };
}

export function validateAvatar(input: {
  buffer: Buffer;
  declaredMime?: string;
}): { mimeType: SupportedAvatarMime; buffer: Buffer } {
  const { buffer, declaredMime } = input;

  if (buffer.byteLength === 0) {
    throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
  }

  if (buffer.byteLength > AVATAR_MAX_BYTES) {
    throw new AvatarValidationError(400, AVATAR_TOO_LARGE_MESSAGE);
  }

  if (declaredMime && !ALLOWED_MIME.has(declaredMime)) {
    throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
  }

  const detectedMime = detectImageMime(buffer);
  if (!detectedMime) {
    throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
  }

  return {
    mimeType: detectedMime,
    buffer,
  };
}

export function validateAndEncodeAvatar(input: {
  buffer: Buffer;
  declaredMime?: string;
}): { mimeType: SupportedAvatarMime; dataUrl: string } {
  const { mimeType, buffer } = validateAvatar(input);
  return {
    mimeType,
    dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
  };
}
