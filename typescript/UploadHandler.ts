import { createHash } from "node:crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import {
  CONTRACT_ID,
  CONTRACT_VERSION,
  TradeSubmissionSchema,
  evaluateSubmissions,
} from "./seamContract.ts";

const s3 = new S3Client({ region: process.env.AWS_REGION ?? "ap-southeast-2" });
const WORM_BUCKET = process.env.WORM_BUCKET!;
const TEN_YEARS_MS = 10 * 365.25 * 24 * 60 * 60 * 1000;

export interface UploadedEvidenceFile {
  filename: string;
  contentType: string;
  bytes: Buffer;
}

export interface HandleDropResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function collectDeclaredFiles(
  entries: ReturnType<typeof TradeSubmissionSchema.parse>["entries"]
): Array<{ filename: string; expectedSha256: string }> {
  const needed: Array<{ filename: string; expectedSha256: string }> = [];
  for (const entry of entries) {
    if ("cal_cert" in entry) {
      needed.push({
        filename: entry.cal_cert,
        expectedSha256: entry.cal_cert_sha256,
      });
    }
    if ("photo" in entry) {
      needed.push({
        filename: entry.photo,
        expectedSha256: entry.photo_sha256,
      });
    }
  }
  return needed;
}

export async function handleTradeDrop(
  rawJson: unknown,
  files: UploadedEvidenceFile[],
  priorAcceptedDrops: unknown[]
): Promise<HandleDropResult> {
  const parsed = TradeSubmissionSchema.safeParse(rawJson);
  if (!parsed.success) {
    return {
      httpStatus: 400,
      body: { error: "ERR_SCHEMA_INVALID", issues: parsed.error.issues },
    };
  }

  const submission = parsed.data;

  let evaluated: ReturnType<typeof evaluateSubmissions>;
  try {
    evaluated = evaluateSubmissions([...priorAcceptedDrops, submission]);
  } catch (err) {
    return {
      httpStatus: 400,
      body: {
        error: "ERR_CONTRACT_RULE",
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }

  const fileMap = new Map(files.map((f) => [f.filename, f]));
  const declared = collectDeclaredFiles(submission.entries);

  for (const item of declared) {
    const uploaded = fileMap.get(item.filename);
    if (!uploaded) {
      return {
        httpStatus: 400,
        body: { error: "ERR_MISSING_EVIDENCE", file: item.filename },
      };
    }
    const actualHash = sha256Hex(uploaded.bytes);
    if (actualHash !== item.expectedSha256) {
      return {
        httpStatus: 400,
        body: {
          error: "ERR_DIGEST_MISMATCH",
          file: item.filename,
          expected: item.expectedSha256,
          actual: actualHash,
        },
      };
    }
  }

  const retainUntil = new Date(Date.now() + TEN_YEARS_MS);
  const prefix = `${CONTRACT_ID}/v${CONTRACT_VERSION}/${submission.asset_tag}/${submission.submission_id}`;

  for (const item of declared) {
    const file = fileMap.get(item.filename)!;
    await s3.send(
      new PutObjectCommand({
        Bucket: WORM_BUCKET,
        Key: `${prefix}/evidence/${file.filename}`,
        Body: file.bytes,
        ContentType: file.contentType,
        ChecksumSHA256: file.bytes
          ? createHash("sha256").update(file.bytes).digest("base64")
          : undefined,
        ObjectLockMode: "COMPLIANCE",
        ObjectLockRetainUntilDate: retainUntil,
      })
    );
  }

  const envelope = Buffer.from(
    JSON.stringify(
      {
        contract_id: CONTRACT_ID,
        contract_version: CONTRACT_VERSION,
        submission,
        asset_status: evaluated[submission.asset_tag].status,
        recorded_at: new Date().toISOString(),
      },
      null,
      2
    )
  );
  const envelopeSha256 = sha256Hex(envelope);

  await s3.send(
    new PutObjectCommand({
      Bucket: WORM_BUCKET,
      Key: `${prefix}/submission.json`,
      Body: envelope,
      ContentType: "application/json",
      ChecksumSHA256: createHash("sha256").update(envelope).digest("base64"),
      ObjectLockMode: "COMPLIANCE",
      ObjectLockRetainUntilDate: retainUntil,
    })
  );

  return {
    httpStatus: 201,
    body: {
      submission_id: submission.submission_id,
      asset_tag: submission.asset_tag,
      asset_status: evaluated[submission.asset_tag].status,
      envelope_sha256: envelopeSha256,
      retain_until: retainUntil.toISOString(),
    },
  };
}
