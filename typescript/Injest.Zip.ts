import { createHash } from "node:crypto";
import AdmZip from "adm-zip";
import {
  handleTradeDrop,
  type UploadedEvidenceFile,
} from "./uploadHandler.ts";

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".pdf": "application/pdf",
};

function mimeFor(filename: string): string {
  const dot = filename.lastIndexOf(".");
  const ext = dot >= 0 ? filename.slice(dot).toLowerCase() : "";
  return MIME[ext] ?? "application/octet-stream";
}

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export async function ingestSubmissionZip(
  zipPath: string,
  priorAcceptedDrops: unknown[]
) {
  const zip = new AdmZip(zipPath);
  const files: UploadedEvidenceFile[] = [];
  let rawJson: Record<string, unknown> | null = null;

  for (const item of zip.getEntries()) {
    if (item.isDirectory) continue;
    const filename = item.entryName.split("/").pop()!;
    if (filename.startsWith("._") || filename === ".DS_Store") continue;

    const bytes = item.getData();
    if (filename === "submission.json") {
      rawJson = JSON.parse(bytes.toString("utf8"));
    } else {
      files.push({ filename, contentType: mimeFor(filename), bytes });
    }
  }

  if (!rawJson || !Array.isArray(rawJson.entries)) {
    return { httpStatus: 400, body: { error: "ERR_MISSING_SUBMISSION_JSON" } };
  }

  const byName = new Map(files.map((f) => [f.filename, f]));
  for (const entry of rawJson.entries as Array<Record<string, unknown>>) {
    if (typeof entry.cal_cert === "string" && byName.has(entry.cal_cert)) {
      entry.cal_cert_sha256 ??= sha256(byName.get(entry.cal_cert)!.bytes);
    }
    if (typeof entry.photo === "string" && byName.has(entry.photo)) {
      entry.photo_sha256 ??= sha256(byName.get(entry.photo)!.bytes);
    }
  }

  return handleTradeDrop(rawJson, files, priorAcceptedDrops);
}
