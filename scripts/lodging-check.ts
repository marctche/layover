// One paid Claude web-search request for one city and month, printed with its sources so you can
// open them and compare by hand. Nothing is saved.
//   pnpm lodging-check "Tokyo, jp" 2027-04
// Needs ANTHROPIC_API_KEY in the environment or .env.local.
import { readFileSync } from "node:fs";
import { createLodgingProvider, monthName } from "@/pricing/lodging/claude";
import { anthropicClient } from "@/server/pricing-run";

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
  const [city, when] = process.argv.slice(2);
  const m = /^(\d{4})-(\d{2})$/.exec(when ?? "");
  if (!city || !m || Number(m[2]) < 1 || Number(m[2]) > 12) {
    console.error('Usage: pnpm lodging-check "<City, country>" <YYYY-MM>');
    process.exit(1);
  }
  loadEnvLocal();
  const year = Number(m[1]);
  const month = Number(m[2]);
  const res = await createLodgingProvider({ client: anthropicClient(process.env.ANTHROPIC_API_KEY ?? ""), captureRaw: true }).estimate({ city, year, month });
  if (res.status !== "ok") {
    console.log(`No estimate: ${res.reason}`);
    if (res.raw) console.log(`What Claude said:\n${res.raw}`);
    return;
  }
  const e = res.estimate;
  console.log(`${city}, ${monthName(month)} ${year}: USD per room for two, per night`);
  console.log(`  low     ${e.lowUsd}  ${e.basis.low}`);
  console.log(`  typical ${e.typicalUsd}  ${e.basis.typical}`);
  console.log(`  high    ${e.highUsd}  ${e.basis.high}`);
  console.log("Sources (open them and compare):");
  for (const s of e.sources) console.log(`  ${s}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : "lodging-check failed");
  process.exit(1);
});
