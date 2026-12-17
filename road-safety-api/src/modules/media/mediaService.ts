import {
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AppEnv } from '../../config/env.js';
import { ValidationError } from '../../utils/errors.js';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
const PRESIGN_EXPIRY_SECONDS = 300;

export class MediaService {
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(env: AppEnv) {
    this.bucket = env.S3_BUCKET;
    this.s3 = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
    });
  }

  getExtensionForMime(mimeType: string): string {
    const ext = MIME_TO_EXT[mimeType];
    if (!ext) {
      throw new ValidationError(`Unsupported MIME type: ${mimeType}`);
    }
    return ext;
  }

  async createPresignedPut(
    storageKey: string,
    mimeType: string,
    sizeBytes: number,
  ): Promise<{ uploadUrl: string; expiresAt: string }> {
    this.getExtensionForMime(mimeType);
    if (sizeBytes <= 0 || sizeBytes > MAX_MEDIA_BYTES) {
      throw new ValidationError('File size must be between 1 byte and 100 MB');
    }

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: storageKey,
      ContentType: mimeType,
      ContentLength: sizeBytes,
    });

    const uploadUrl = await getSignedUrl(this.s3, command, {
      expiresIn: PRESIGN_EXPIRY_SECONDS,
    });
    const expiresAt = new Date(Date.now() + PRESIGN_EXPIRY_SECONDS * 1000).toISOString();

    return { uploadUrl, expiresAt };
  }

  async createPresignedGet(storageKey: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: storageKey,
    });
    return getSignedUrl(this.s3, command, {
      expiresIn: PRESIGN_EXPIRY_SECONDS,
    });
  }

  async verifyUploadedObject(storageKey: string): Promise<
    | { exists: true; sizeBytes: number; contentType?: string }
    | { exists: false; reason: 'INVALID_SIZE' | 'OBJECT_NOT_FOUND' }
  > {
    try {
      const head = await this.s3.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: storageKey }),
      );
      const size = head.ContentLength ?? 0;
      if (size <= 0 || size > MAX_MEDIA_BYTES) {
        return { exists: false, reason: 'INVALID_SIZE' };
      }
      return { exists: true, sizeBytes: size, contentType: head.ContentType };
    } catch (err: any) {
      if (err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404) {
        return { exists: false, reason: 'OBJECT_NOT_FOUND' };
      }
      throw err;
    }
  }

  async checkBucketHealth(): Promise<void> {
    await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }
}
