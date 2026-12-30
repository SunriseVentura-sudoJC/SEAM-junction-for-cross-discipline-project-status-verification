import { createHash, createPublicKey, verify } from "node:crypto";

export interface TrustedSigner {
  keyId: string;
  publicKeyPem: string;
  allowedTrades: readonly string[];
  revoked?: boolean;
}

export interface DetachedSignature {
  key_id: string;
  signature_base64: string;
  submission_sha256: string;
}

export type SignatureCheckResult =
  | { ok: true; keyId: string; submissionSha256: string }
  | { ok: false; error: string; detail: string };

export function verifyDetachedSubmissionSignature(
  rawSubmissionBytes: Buffer,
  signatureMeta: DetachedSignature,
  submittedByTrade: string,
  trustedSigners: readonly TrustedSigner[]
): SignatureCheckResult {
  const signer = trustedSigners.find((s) => s.keyId === signatureMeta.key_id);
  if (!signer) {
    return {
      ok: false,
      error: "ERR_UNKNOWN_SIGNER",
      detail: `Key "${signatureMeta.key_id}" is not in the trusted signer allowlist`,
    };
  }

  if (signer.revoked) {
    return {
      ok: false,
      error: "ERR_SIGNER_REVOKED",
      detail: `Key "${signer.key_id}" has been revoked`,
    };
  }

  if (!signer.allowedTrades.includes(submittedByTrade)) {
    return {
      ok: false,
      error: "ERR_SIGNER_TRADE_MISMATCH",
      detail: `Key "${signer.key_id}" cannot sign submissions for trade "${submittedByTrade}"`,
    };
  }

  const actualSha256 = createHash("sha256")
    .update(rawSubmissionBytes)
    .digest("hex");

  if (actualSha256 !== signatureMeta.submission_sha256) {
    return {
      ok: false,
      error: "ERR_DIGEST_MISMATCH",
      detail: `Expected submission.json digest ${signatureMeta.submission_sha256}, got ${actualSha256}`,
    };
  }

  let valid = false;
  try {
    const publicKey = createPublicKey(signer.publicKeyPem);
    const sigBytes = Buffer.from(signatureMeta.signature_base64, "base64");
    valid = verify(null, rawSubmissionBytes, publicKey, sigBytes);
  } catch (err) {
    return {
      ok: false,
      error: "ERR_SIGNATURE_MALFORMED",
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  if (!valid) {
    return {
      ok: false,
      error: "ERR_SIGNATURE_INVALID",
      detail: `Ed25519 verification failed for key "${signer.key_id}"`,
    };
  }

  return { ok: true, keyId: signer.keyId, submissionSha256: actualSha256 };
}
