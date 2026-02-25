import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

type R2Config = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

function loadR2Config(): R2Config {
  const endpoint = process.env.R2_ENDPOINT;
  const bucket = process.env.R2_BUCKET;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("R2 env is missing. Set R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY");
  }

  return { endpoint, bucket, accessKeyId, secretAccessKey };
}

function createClient(cfg: R2Config): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: cfg.endpoint,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
}

export async function uploadJobFile(
  jobId: string,
  filename: string,
  bytes: Uint8Array,
  contentType?: string,
): Promise<string> {
  const cfg = loadR2Config();
  const s3 = createClient(cfg);
  const key = `jobs/${jobId}/source/${filename}`;
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: bytes,
      ContentType: contentType || "application/octet-stream",
    }),
  );
  return key;
}

export async function signedGetUrl(key: string, expiresInSec = 900): Promise<string> {
  const cfg = loadR2Config();
  const s3 = createClient(cfg);
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
    }),
    { expiresIn: expiresInSec },
  );
}
