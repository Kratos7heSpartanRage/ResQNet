import type { MediaType, PresignMediaRequest } from '@samplewave-51bit/dispatch-core';
import { apiClient } from './api';

export interface MediaUploadItem {
  localId: string;
  incidentId: string;
  fileName: string;
  mediaType: MediaType;
  mimeType: PresignMediaRequest['mimeType'];
  sizeBytes: number;
  status: 'QUEUED' | 'UPLOADING' | 'RETRYING' | 'UPLOADED' | 'FAILED';
  progressPct: number;
  attempts: number;
  errorMessage?: string;
  mediaId?: string;
}

const ALLOWED_MIME_TYPES = new Set<PresignMediaRequest['mimeType']>([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function inferMediaDescriptor(file: File): {
  mediaType: MediaType;
  mimeType: PresignMediaRequest['mimeType'];
} {
  const mime = file.type as PresignMediaRequest['mimeType'];
  if (ALLOWED_MIME_TYPES.has(mime)) {
    return {
      mediaType: mime.startsWith('video/') ? 'VIDEO' : 'IMAGE',
      mimeType: mime,
    };
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.mov')) {
    return { mediaType: 'VIDEO', mimeType: 'video/mp4' };
  }
  return { mediaType: 'IMAGE', mimeType: 'image/jpeg' };
}

export async function uploadMediaWithRetry(params: {
  incidentId: string;
  file: File;
  bystanderToken: string | null;
  maxRetries?: number;
  retryDelayMs?: number;
  onProgress: (patch: Partial<MediaUploadItem>) => void;
}): Promise<{ ok: boolean; mediaId?: string; errorMessage?: string }> {
  const {
    incidentId,
    file,
    bystanderToken,
    maxRetries = 3,
    retryDelayMs = 450,
    onProgress,
  } = params;

  const { mediaType, mimeType } = inferMediaDescriptor(file);
  const sizeBytes = Math.max(1, file.size);

  if (sizeBytes > 100 * 1024 * 1024) {
    onProgress({
      status: 'FAILED',
      errorMessage: 'File exceeds 100 MB limit',
    });
    return { ok: false, errorMessage: 'File exceeds 100 MB limit' };
  }

  let presigned: { mediaId: string; uploadUrl: string };
  try {
    onProgress({ status: 'UPLOADING', progressPct: 15, attempts: 1 });
    presigned = await apiClient.presignMedia(
      incidentId,
      { mediaType, mimeType, sizeBytes },
      bystanderToken,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to presign media';
    onProgress({ status: 'FAILED', errorMessage: message });
    return { ok: false, errorMessage: message };
  }

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      onProgress({
        status: attempt === 1 ? 'UPLOADING' : 'RETRYING',
        progressPct: 35 + Math.min(45, attempt * 15),
        attempts: attempt,
        mediaId: presigned.mediaId,
        errorMessage: undefined,
      });

      const putRes = await fetch(presigned.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: file,
      });

      if (!putRes.ok) {
        throw new Error(`Upload error (${putRes.status})`);
      }

      onProgress({ progressPct: 90 });
      await apiClient.confirmMedia(
        incidentId,
        { mediaId: presigned.mediaId, uploadStatus: 'UPLOADED' },
        bystanderToken,
      );

      onProgress({
        status: 'UPLOADED',
        progressPct: 100,
        attempts: attempt,
        mediaId: presigned.mediaId,
      });
      return { ok: true, mediaId: presigned.mediaId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network drop during upload';
      if (attempt < maxRetries) {
        onProgress({
          status: 'RETRYING',
          attempts: attempt,
          errorMessage: `${msg} — retrying (${attempt}/${maxRetries - 1})`,
        });
        await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
      } else {
        await apiClient
          .confirmMedia(
            incidentId,
            { mediaId: presigned.mediaId, uploadStatus: 'FAILED' },
            bystanderToken,
          )
          .catch(() => undefined);
        onProgress({
          status: 'FAILED',
          attempts: attempt,
          errorMessage: `${msg} — queued for manual/online retry`,
          mediaId: presigned.mediaId,
        });
        return { ok: false, mediaId: presigned.mediaId, errorMessage: msg };
      }
    }
  }

  return { ok: false, errorMessage: 'Upload failed' };
}
