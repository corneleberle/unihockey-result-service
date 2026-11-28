import { AwsClient } from "aws4fetch";
import type { ImageStorage } from "./ports.js";

/**
 * Bildablage im Neon-Bucket (S3-kompatibel, path-style). Der Bucket ist `public_read`,
 * die URL ist damit ohne Anmeldung abrufbar und taugt als `image_url` für Instagram.
 */
export class S3ImageStorage implements ImageStorage {
  private readonly aws: AwsClient;
  private readonly base: string;

  constructor(opts: { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; region?: string }) {
    this.aws = new AwsClient({
      accessKeyId: opts.accessKeyId,
      secretAccessKey: opts.secretAccessKey,
      region: opts.region ?? "auto",
      service: "s3",
    });
    this.base = `${opts.endpoint.replace(/\/$/, "")}/${opts.bucket}/`;
  }

  static fromEnv(bucket: string, env: Record<string, string | undefined> = process.env): S3ImageStorage {
    const need = (k: string) => {
      const v = env[k];
      if (!v) throw new Error(`${k} fehlt (Object Storage im Branch aktiv?)`);
      return v;
    };
    return new S3ImageStorage({
      endpoint: need("AWS_ENDPOINT_URL_S3"),
      bucket,
      accessKeyId: need("AWS_ACCESS_KEY_ID"),
      secretAccessKey: need("AWS_SECRET_ACCESS_KEY"),
      region: env["AWS_REGION"],
    });
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<string> {
    const url = this.base + key.split("/").map(encodeURIComponent).join("/");
    const res = await this.aws.fetch(url, {
      method: "PUT",
      body: bytes as Uint8Array<ArrayBuffer>,
      headers: { "content-type": contentType, "cache-control": "public, max-age=31536000, immutable" },
    });
    if (!res.ok) throw new Error(`Upload ${key} fehlgeschlagen: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return url;
  }
}
