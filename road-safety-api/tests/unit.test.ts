import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { EscalationScheduler } from '../src/modules/incidents/escalationScheduler.js';
import { MediaService } from '../src/modules/media/mediaService.js';

const BASE_ENV = {
  NODE_ENV: 'test' as const,
  PORT: '3000',
  DATABASE_URL: 'postgresql://roadsafety:pass@localhost:5432/roadsafety',
  JWT_SECRET: 'access-secret-must-be-at-least-32-chars',
  JWT_REFRESH_SECRET: 'refresh-secret-must-be-at-least-32-chars',
  BYSTANDER_JWT_SECRET: 'bystander-secret-must-be-at-least-32-chars',
  S3_REGION: 'ap-south-1',
  S3_BUCKET: 'incident-media',
  S3_ACCESS_KEY: 'minioadmin',
  S3_SECRET_KEY: 'minioadmin_dev_password',
  CORS_ORIGIN: 'http://localhost:5173',
};

describe('Unit Tests: Env Config, EscalationScheduler & MediaService', () => {
  it('enforces distinct JWT secrets and forbids default S3 creds / missing REDIS_URL in production', () => {
    expect(() => loadEnv(BASE_ENV)).not.toThrow();

    expect(() =>
      loadEnv({
        ...BASE_ENV,
        JWT_REFRESH_SECRET: BASE_ENV.JWT_SECRET,
      }),
    ).toThrow(/distinct/i);

    expect(() =>
      loadEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
        REDIS_URL: 'redis://localhost:6379',
      }),
    ).toThrow(/Default MinIO credentials/i);

    expect(() =>
      loadEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
        S3_ACCESS_KEY: 'prod-real-key',
        S3_SECRET_KEY: 'prod-real-secret',
        REDIS_URL: undefined,
      }),
    ).toThrow(/REDIS_URL is required/i);

    expect(() =>
      loadEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
        S3_ACCESS_KEY: 'prod-real-key',
        S3_SECRET_KEY: 'prod-real-secret',
        REDIS_URL: 'redis://redis.prod.internal:6379',
      }),
    ).not.toThrow();
  });

  it('schedules and cancels escalation waves cleanly via EscalationScheduler fallback timers', async () => {
    vi.useFakeTimers();
    const scheduler = new EscalationScheduler();
    const fired: Array<{ incidentId: string; wave: number }> = [];

    scheduler.setHandler(async (incidentId, wave) => {
      fired.push({ incidentId, wave });
    });

    await scheduler.schedule('inc-1', [1000, 2000]);
    await scheduler.schedule('inc-2', [1000, 2000]);

    // Cancel inc-1 before Wave 1 fires
    await scheduler.clearIncident('inc-1');

    await vi.advanceTimersByTimeAsync(1100);
    expect(fired).toEqual([{ incidentId: 'inc-2', wave: 1 }]);

    // Close cancels remaining inc-2 Wave 2 timer
    await scheduler.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fired).toEqual([{ incidentId: 'inc-2', wave: 1 }]);

    vi.useRealTimers();
  });

  it('validates MIME types, file size bounds, and S3 HeadObject errors in MediaService', async () => {
    const env = loadEnv(BASE_ENV);
    const mediaService = new MediaService(env);

    expect(mediaService.getExtensionForMime('image/jpeg')).toBe('jpg');
    expect(mediaService.getExtensionForMime('video/mp4')).toBe('mp4');
    expect(() => mediaService.getExtensionForMime('application/x-msdownload')).toThrow();

    await expect(
      mediaService.createPresignedPut('incidents/1/a.jpg', 'image/jpeg', 0),
    ).rejects.toThrow(/100 MB/);

    await expect(
      mediaService.createPresignedPut('incidents/1/a.jpg', 'image/jpeg', 101 * 1024 * 1024),
    ).rejects.toThrow(/100 MB/);

    const presigned = await mediaService.createPresignedPut(
      'incidents/1/a.jpg',
      'image/jpeg',
      4096,
    );
    expect(presigned.uploadUrl).toContain('incidents/1/a.jpg');

    const s3Client = (mediaService as any).s3;
    vi.spyOn(s3Client, 'send')
      .mockResolvedValueOnce({ ContentLength: 0 })
      .mockRejectedValueOnce({ name: 'NotFound', $metadata: { httpStatusCode: 404 } })
      .mockResolvedValueOnce({ ContentLength: 4096, ContentType: 'image/jpeg' });

    expect(await mediaService.verifyUploadedObject('k1')).toEqual({
      exists: false,
      reason: 'INVALID_SIZE',
    });
    expect(await mediaService.verifyUploadedObject('k2')).toEqual({
      exists: false,
      reason: 'OBJECT_NOT_FOUND',
    });
    expect(await mediaService.verifyUploadedObject('k3')).toEqual({
      exists: true,
      sizeBytes: 4096,
      contentType: 'image/jpeg',
    });
  });
});
