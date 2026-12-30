
1. Minimal map + Normalized 0..1 Addition for seamContract.ts

Drop only these two blocks into your existing seamContract.ts—nothing else needs to change:
ts
const UnitCoord = z.number().finite().min(0).max(1);

export const SiteMapSchema = z
  .object({
    filename: NonEmptyString,
    map_sha256: Sha256Schema,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict();

export const SITE_MAP = SiteMapSchema.parse({
  filename: "hall-b-row-04.svg",
  map_sha256: "0".repeat(64), // replace with real SHA-256 of frozen map file
  width: 800,
  height: 260,
});
Use code with caution.
Then replace the pixel x/y values on CONTRACT with 0..1 fractions (200/800 = 0.25, 460/800 = 0.575, 130/260 = 0.5):
ts
// Inside CONTRACT["PDU-B2"]:
x: UnitCoord.parse(0.25),
y: UnitCoord.parse(0.5),

// Inside CONTRACT["CRAC-04"]:
x: UnitCoord.parse(0.575),
y: UnitCoord.parse(0.5),
Use code with caution.
At render time, multiply pin.x * SITE_MAP.width and pin.y * SITE_MAP.height inside viewBox="0 0 800 260".
