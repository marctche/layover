// Lists a sample of stored live flight quotes with their Google Flights links. Read-only; no paid calls.
//   pnpm spot-check            (25 most recent)
//   pnpm spot-check --limit 10
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in the environment or .env.local.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createServiceDb } from "@/db/service";
import { renderSpotCheck } from "@/pricing/service/spot-check";
import { createPricingStore } from "@/server/pricing-store";

function loadEnvLocal() {
  try {
    for (const line of readFileSync(".env.local", "utf8").split("\n")) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m && process.env[m[1] as string] === undefined) process.env[m[1] as string] = (m[2] as string).replace(/^["']|["']$/g, "");
    }
  } catch {
    // No .env.local: rely on the environment.
  }
}

async function main() {
  const { values } = parseArgs({ options: { limit: { type: "string", default: "25" } } });
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    console.error("--limit must be a whole number from 1 to 200");
    process.exit(1);
  }
  loadEnvLocal();
  console.log(renderSpotCheck(await createPricingStore(createServiceDb()).listLiveQuoteSample(limit)));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "spot-check failed");
  process.exit(1);
});
