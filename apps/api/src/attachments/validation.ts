import { extname } from 'node:path';
import { AttachmentError, type FileInput } from './contracts.js';
export const MAX_BYTES = 10 * 1024 * 1024;
export const TOO_LARGE = 'Kích thước file không được vượt quá 10MB';
const extensions: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
export const DEFAULT_MIMES = ['application/pdf', 'image/png', 'image/jpeg'];
export function validateFile({ filename, mimeType, bytes }: FileInput, allowed = DEFAULT_MIMES): string {
  if (bytes.length > MAX_BYTES) throw new AttachmentError(413, 'FILE_TOO_LARGE', TOO_LARGE);
  if (!bytes.length) throw new AttachmentError(400, 'EMPTY_FILE', 'File không được rỗng.');
  const hasControls = [...filename].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (!filename.trim() || Buffer.byteLength(filename) > 255 || hasControls || /[/\\<>]/u.test(filename) || filename.includes('..')) {
    throw new AttachmentError(400, 'INVALID_FILENAME', 'Tên file không hợp lệ.');
  }
  const detected = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png'
    : bytes.length >= 3 && bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'image/jpeg'
    : /^%PDF-\d\.\d/.test(bytes.subarray(0, 8).toString('ascii')) ? 'application/pdf' : null;
  if (!detected || !allowed.includes(detected) || detected !== mimeType || extensions[extname(filename).toLowerCase()] !== detected) {
    throw new AttachmentError(415, 'INVALID_FILE_TYPE', 'Định dạng file không hợp lệ');
  }
  return detected;
}
