import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const [cmd, arg1, arg2, arg3, arg4] = process.argv.slice(2);

if (cmd === "keygen" && arg1) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  writeFileSync(`${arg1}.pub.pem`, publicKey);
  writeFileSync(`${arg1}.key.pem`, privateKey, { mode: 0o600 });
  console.log(`Wrote ${arg1}.pub.pem (share) and ${arg1}.key.pem (keep private)`);
} else if (cmd === "sign" && arg1 && arg2 && arg3) {
  const raw = readFileSync(arg1);
  const key = createPrivateKey(readFileSync(arg2));
  const out = arg4 ?? "submission.sig.json";
  const sig = {
    key_id: arg3,
    signature_base64: sign(null, raw, key).toString("base64"),
    submission_sha256: createHash("sha256").update(raw).digest("hex"),
  };
  writeFileSync(out, JSON.stringify(sig, null, 2) + "\n");
  console.log(`Wrote ${out}`);
} else {
  console.error(
    "Usage:\n  node signSubmission.ts keygen <prefix>\n  node signSubmission.ts sign <submission.json> <private.key.pem> <key_id> [out.json]"
  );
  process.exit(1);
}
