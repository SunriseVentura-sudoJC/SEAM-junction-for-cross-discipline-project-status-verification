import { z } from "zod";

export const CONTRACT_ID = "SEAM-HALL-B-ROW-04";
export const CONTRACT_VERSION = "1.0.0";

export const TradeSchema = z.enum(["electrical", "thermography", "mechanical"]);
export type Trade = z.infer<typeof TradeSchema>;

export const RecordModeSchema = z.enum(["sandbox", "production"]);
export type RecordMode = z.infer<typeof RecordModeSchema>;

const Sha256Schema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "Expected lowercase 64-char SHA-256 hex digest");

const NonEmptyString = z.string().trim().min(1);

const FiniteNumber = z
  .number({
    required_error: "Expected a number",
    invalid_type_error: "Value must be a JSON number (not string, null, or boolean)",
  })
  .finite("Value must be finite");

const StrictBoolean = z.boolean({
  required_error: "Expected a boolean",
  invalid_type_error: "Value must be a JSON boolean (true or false)",
});

const BaseSubmissionMeta = {
  asset_tag: z.enum(["PDU-B2", "CRAC-04"]),
  contract_version: z.literal(CONTRACT_VERSION),
  mode: RecordModeSchema,
  submitted_by_trade: TradeSchema,
  submitted_at: z.string().datetime({ offset: true }),
  supersedes_submission_id: NonEmptyString.optional(),
  submission_id: NonEmptyString,
};

const InsulationResistanceEntry = z
  .object({
    test: z.literal("insulation_resistance_mohm"),
    value: FiniteNumber,
    cal_cert: NonEmptyString,
    cal_cert_sha256: Sha256Schema,
  })
  .strict();

const ThermalDeltaEntry = z
  .object({
    test: z.literal("thermal_delta_c"),
    value: FiniteNumber,
    photo: NonEmptyString,
    photo_sha256: Sha256Schema,
  })
  .strict();

const BreakerTripEntry = z
  .object({
    test: z.literal("breaker_trip_ms"),
    value: FiniteNumber,
    license_no: NonEmptyString,
  })
  .strict();

const SupplyAirEntry = z
  .object({
    test: z.literal("supply_air_c"),
    value: FiniteNumber,
    cal_cert: NonEmptyString,
    cal_cert_sha256: Sha256Schema,
  })
  .strict();

const CondensateLeakEntry = z
  .object({
    test: z.literal("condensate_leak_pass"),
    value: StrictBoolean,
    photo: NonEmptyString,
    photo_sha256: Sha256Schema,
  })
  .strict();

export const TestEntrySchema = z.discriminatedUnion("test", [
  InsulationResistanceEntry,
  ThermalDeltaEntry,
  BreakerTripEntry,
  SupplyAirEntry,
  CondensateLeakEntry,
]);
export type TestEntry = z.infer<typeof TestEntrySchema>;
export type TestName = TestEntry["test"];

export const TradeSubmissionSchema = z
  .object({
    ...BaseSubmissionMeta,
    entries: z.array(TestEntrySchema).min(1),
  })
  .strict();
export type TradeSubmission = z.infer<typeof TradeSubmissionSchema>;

interface RuleMeta {
  owner: Trade;
  unit: string;
  limitLabel: string;
  check: (entry: TestEntry) => string | null;
}

export const CONTRACT = {
  "PDU-B2": {
    x: 200,
    y: 130,
    rules: {
      insulation_resistance_mohm: {
        owner: "electrical",
        unit: "MΩ",
        limitLabel: "≥ 100 MΩ",
        check: (e) =>
          e.test === "insulation_resistance_mohm" && e.value < 100
            ? `insulation_resistance_mohm=${e.value} (<100)`
            : null,
      },
      thermal_delta_c: {
        owner: "thermography",
        unit: "°C",
        limitLabel: "≤ 15 °C",
        check: (e) =>
          e.test === "thermal_delta_c" && e.value > 15
            ? `thermal_delta_c=${e.value} (>15)`
            : null,
      },
      breaker_trip_ms: {
        owner: "electrical",
        unit: "ms",
        limitLabel: "≤ 45 ms",
        check: (e) =>
          e.test === "breaker_trip_ms" && e.value > 45
            ? `breaker_trip_ms=${e.value} (>45)`
            : null,
      },
    },
  },
  "CRAC-04": {
    x: 460,
    y: 130,
    rules: {
      supply_air_c: {
        owner: "mechanical",
        unit: "°C",
        limitLabel: "≤ 20 °C",
        check: (e) =>
          e.test === "supply_air_c" && e.value > 20
            ? `supply_air_c=${e.value} (>20)`
            : null,
      },
      condensate_leak_pass: {
        owner: "mechanical",
        unit: "bool",
        limitLabel: "= true",
        check: (e) =>
          e.test === "condensate_leak_pass" && e.value !== true
            ? `condensate_leak_pass=${e.value} (expected true)`
            : null,
      },
    },
  },
} as const satisfies Record<
  "PDU-B2" | "CRAC-04",
  { x: number; y: number; rules: Partial<Record<TestName, RuleMeta>> }
>;

export type AssetTag = keyof typeof CONTRACT;

export interface SlotRecord {
  submission_id: string;
  submitted_by_trade: Trade;
  submitted_at: string;
  mode: RecordMode;
  entry: TestEntry;
  gate_error: string | null;
}

export interface EvaluatedSlot {
  status: "pending" | "pass" | "fail";
  active: SlotRecord | null;
  history: SlotRecord[];
  errors: string[];
}

export function evaluateSubmissions(rawPayloads: unknown[]): Record<
  AssetTag,
  { status: "pending" | "pass" | "fail"; slots: Record<string, EvaluatedSlot> }
> {
  const slotsByAsset = {} as Record<AssetTag, Record<string, EvaluatedSlot>>;

  for (const tag of Object.keys(CONTRACT) as AssetTag[]) {
    slotsByAsset[tag] = {};
    for (const testName of Object.keys(CONTRACT[tag].rules)) {
      slotsByAsset[tag][testName] = {
        status: "pending",
        active: null,
        history: [],
        errors: [],
      };
    }
  }

  for (const raw of rawPayloads) {
    const parsed = TradeSubmissionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid submission payload: ${parsed.error.message}`);
    }

    const sub = parsed.data;
    const assetRules = CONTRACT[sub.asset_tag].rules as Partial<
      Record<TestName, RuleMeta>
    >;

    for (const entry of sub.entries) {
      const rule = assetRules[entry.test];
      if (!rule) {
        throw new Error(
          `Test "${entry.test}" is not defined on asset "${sub.asset_tag}"`
        );
      }
      if (sub.submitted_by_trade !== rule.owner) {
        throw new Error(
          `Trade "${sub.submitted_by_trade}" cannot submit "${entry.test}" (owned by "${rule.owner}")`
        );
      }

      const slot = slotsByAsset[sub.asset_tag][entry.test];
      const gateError =
        sub.mode === "production" &&
        entry.test === "breaker_trip_ms" &&
        entry.license_no === "NSW-EC-44109"
          ? "mock license NSW-EC-44109 blocked in production mode"
          : rule.check(entry);

      const record: SlotRecord = {
        submission_id: sub.submission_id,
        submitted_by_trade: sub.submitted_by_trade,
        submitted_at: sub.submitted_at,
        mode: sub.mode,
        entry,
        gate_error: gateError,
      };

      slot.history.push(record);
      slot.active = record;
      slot.errors = gateError ? [gateError] : [];
      slot.status = gateError ? "fail" : "pass";
    }
  }

  const summary = {} as Record<
    AssetTag,
    { status: "pending" | "pass" | "fail"; slots: Record<string, EvaluatedSlot> }
  >;

  for (const tag of Object.keys(CONTRACT) as AssetTag[]) {
    const slotValues = Object.values(slotsByAsset[tag]);
    const status = slotValues.some((s) => s.status === "fail")
      ? "fail"
      : slotValues.every((s) => s.status === "pass")
        ? "pass"
        : "pending";
    summary[tag] = { status, slots: slotsByAsset[tag] };
  }

  return summary;
}
