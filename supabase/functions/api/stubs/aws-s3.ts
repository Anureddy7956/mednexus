// S3 is only used when S3_BUCKET is set; the api function stores images in Postgres (STORAGE=db).
const unavailable = (): never => {
  throw new Error("S3 is not available in the Supabase api function");
};
export class S3Client {
  constructor() {
    unavailable();
  }
}
export class PutObjectCommand {
  constructor() {
    unavailable();
  }
}
export class GetObjectCommand extends PutObjectCommand {}
