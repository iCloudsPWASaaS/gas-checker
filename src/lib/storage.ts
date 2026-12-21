import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/lib/env";

let s3: S3Client | null = null;
function getS3() {
  if (!s3) {
    s3 = new S3Client({
      region: env.s3Region,
      endpoint: env.s3Endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: env.s3AccessKeyId, secretAccessKey: env.s3SecretAccessKey },
    });
  }
  return s3;
}

export async function uploadFile(path: string, body: Buffer | Uint8Array, contentType: string) {
  const client = getS3();
  await client.send(new PutObjectCommand({ Bucket: env.s3Bucket, Key: path, Body: body, ContentType: contentType }));
  return { path };
}

export async function getSignedDownloadUrl(path: string, expiresIn: number) {
  const client = getS3();
  const cmd = new GetObjectCommand({ Bucket: env.s3Bucket, Key: path });
  const url = await getSignedUrl(client, cmd, { expiresIn });
  return url;
}

export async function getFileBuffer(path: string): Promise<Buffer> {
  const client = getS3();
  const res = await client.send(new GetObjectCommand({ Bucket: env.s3Bucket, Key: path }));
  const bytes = await res.Body!.transformToByteArray();
  return Buffer.from(bytes);
}
