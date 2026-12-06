import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';

/**
 * Where medical images are kept. Clients never get a public link.
 *  - S3_BUCKET set → a PRIVATE S3 (or S3-compatible, e.g. Cloudflare R2 via S3_ENDPOINT) bucket;
 *    the app gets 10-minute signed URLs.
 *  - STORAGE=db    → the Postgres StoredFile table (for hosts with no persistent disk, like Render free).
 *  - otherwise     → ./uploads on this machine (local development).
 * The db and local modes are served through an authenticated route with the consent check.
 */
const s3 = env.S3_BUCKET
  ? new S3Client({ region: env.AWS_REGION, ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}) })
  : null;
const LOCAL_DIR = path.resolve('uploads');

export async function putObject(patientId: string, buf: Buffer, mime: string, ext = 'jpg'): Promise<string> {
  const key = `patients/${patientId}/${randomUUID()}.${ext}`;
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: buf,
        ContentType: mime,
        // AWS: ask for server-side encryption. S3-compatible stores (R2) encrypt at rest themselves.
        ...(env.S3_ENDPOINT ? {} : { ServerSideEncryption: 'AES256' as const }),
      }),
    );
  } else if (env.STORAGE === 'db') {
    await prisma.storedFile.create({ data: { key, mime, data: new Uint8Array(buf) } });
  } else {
    const file = path.join(LOCAL_DIR, key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, buf);
  }
  return key;
}

/** Reads an object stored in db or local mode (S3 objects are fetched by the app via signed URLs). */
export async function readObject(key: string): Promise<{ buf: Buffer; mime: string }> {
  if (env.STORAGE === 'db') {
    const row = await prisma.storedFile.findUnique({ where: { key } });
    if (!row) throw new Error('not found');
    return { buf: Buffer.from(row.data), mime: row.mime };
  }
  const file = path.resolve(LOCAL_DIR, key);
  if (!file.startsWith(LOCAL_DIR + path.sep)) throw new Error('bad key');
  return { buf: await readFile(file), mime: 'image/jpeg' };
}

/** URL the app can load the image from for the next 10 minutes. */
export async function objectUrl(key: string): Promise<string> {
  if (s3) return getSignedUrl(s3, new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }), { expiresIn: 600 });
  return `/v1/files/${key}`;
}
