# SEAM-HALL-B-ROW-04

Minimal, versioned handover contract for multi-trade commissioning (`PDU-B2` and `CRAC-04`).

Seam contracts only sit at the narrow handoffs where files, exports, spreadsheets, and emails already cross between teams or companies. If you build, sell, or implement enterprise software, these schemas are free to adopt, adapt, or embed as preflight checks so cleaner data reaches your platform on day one.

## Files

```text
.
├── seamContract.ts   # Shared Zod schema, per-trade rules, and append-only evaluator
├── uploadHandler.ts  # Node.js gate checking digests and locking records to S3 WORM
├── ingestZip.ts      # Unpacks a flat .zip drop, computes missing SHA-256 digests, and calls handleTradeDrop
├── form.html         # Static CSP-safe helper page (zero inline scripts or styles)
└── form.js           # Emits typed submission.json for one asset and trade
```

## How a Submission Flows

1. Open `form.html` + `form.js` served from the same origin (`Content-Security-Policy: default-src 'self'`).
2. Select the asset (`PDU-B2` or `CRAC-04`), trade (`electrical`, `thermography`, or `mechanical`), and mode (`sandbox` or `production`), enter measured values, and pick the matching PDF/JPG evidence files.
3. Click **Download submission.json**. Place `submission.json` and the evidence files into one flat folder and zip it (for example, `PDU-B2_sub-001.zip`).
4. Pass the archive to `ingestSubmissionZip(zipPath, priorAcceptedDrops)`. Missing `*_sha256` fields are computed from the file bytes on arrival, while any pre-populated digest is verified as-is.
5. `handleTradeDrop` validates types, trade ownership, and evidence digests against `seamContract.ts`, then writes the evidence files and `submission.json` envelope to S3 Object Lock (`COMPLIANCE` mode, 10-year retention). Failed test limits (such as `thermal_delta_c > 15`) are locked into WORM alongside passing rows rather than discarded.
6. On a retest, send a new archive (`PDU-B2_sub-002.zip`) with `supersedes_submission_id` set to the earlier `submission_id` so both records remain intact.

## Setup

Requires Node.js 22+ (native TypeScript execution) and three dependencies:

```bash
npm install zod adm-zip @aws-sdk/client-s3
```

Set environment variables before calling `handleTradeDrop` or `ingestSubmissionZip`:

```bash
export AWS_REGION=ap-southeast-2
export WORM_BUCKET=your-compliance-locked-bucket
```

## Quick Smoke Test

Run a dry check against `seamContract.ts` directly without AWS credentials:

```bash
node --input-type=module -e '
import { evaluateSubmissions } from "./seamContract.ts";

const digest = "a".repeat(64);
const result = evaluateSubmissions([
  {
    asset_tag: "PDU-B2",
    contract_version: "1.0.0",
    mode: "sandbox",
    submitted_by_trade: "electrical",
    submitted_at: "2026-12-30T10:00:00+11:00",
    submission_id: "sub-001",
    entries: [
      { test: "insulation_resistance_mohm", value: 140, cal_cert: "CAL-8821.pdf", cal_cert_sha256: digest },
      { test: "breaker_trip_ms", value: 32, license_no: "NSW-EC-44109" }
    ]
  },
  {
    asset_tag: "PDU-B2",
    contract_version: "1.0.0",
    mode: "sandbox",
    submitted_by_trade: "thermography",
    submitted_at: "2026-12-30T10:05:00+11:00",
    submission_id: "sub-002",
    entries: [
      { test: "thermal_delta_c", value: 18.2, photo: "ir_pdu_b2.jpg", photo_sha256: digest }
    ]
  }
]);

console.log(JSON.stringify(result["PDU-B2"], null, 2));
'
```

Expected status on `PDU-B2`: `"fail"` with `thermal_delta_c=18.2 (>15)` recorded under `slots.thermal_delta_c.errors`, while both electrical slots show `"pass"`.

## License

Apache-2.0
