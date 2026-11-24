export class AttachmentError extends Error {
  constructor(public readonly statusCode: number, public readonly code: string, message: string) { super(message); }
}
export interface FileInput { filename: string; mimeType: string; bytes: Buffer }
export interface UrlOptions { filename: string; mimeType: string; download: boolean }
export interface StorageProvider {
  put(input: { key: string; bytes: Buffer; contentType: string }): Promise<void>;
  getSignedUrl(key: string, ttlSeconds: number, options: UrlOptions): Promise<string>;
  delete(key: string): Promise<void>;
}
export interface AttachmentDto {
  id: string; cardId: string; filename: string; mimeType: string; sizeBytes: number;
  uploadedBy: { id: string | null; name: string }; createdAt: string; isImage: boolean; isCover: boolean;
}
