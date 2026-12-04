import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';

/**
 * Medical images go to a PRIVATE S3 bucket (server-side encrypted).
 * Clients only ever get short-lived signed URLs. Without S3_BUCKET (local dev),
 * files are written to ./uploads and served through an authenticated route.
 */
const s3 = env.S3_BUCKET ? new S3Client({ region: env.AWS_REGION }) : null;
const LOCAL_DIR = path.resolve('uploads');

export async function putObject(patientId: string, buf: Buffer, mime: string, ext = 'jpg'): Promise<string> {
  const key = `patients/${patientId}/${randomUUID()}.${ext}`;
  if (s3) {
    await s3.send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: buf, ContentType: mime, ServerSideEncryption: 'AES256' }));
  } else {
    const file = path.join(LOCAL_DIR, key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, buf);
  }
  return key;
}

export async function readLocalObject(key: string): Promise<Buffer> {
  const file = path.resolve(LOCAL_DIR, key);
  if (!file.startsWith(LOCAL_DIR + path.sep)) throw new Error('bad key');
  return readFile(file);
}

/** URL the app can load the image from for the next 10 minutes. */
export async function objectUrl(key: string): Promise<string> {
  if (s3) return getSignedUrl(s3, new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }), { expiresIn: 600 });
  return `/v1/files/${key}`;
}
