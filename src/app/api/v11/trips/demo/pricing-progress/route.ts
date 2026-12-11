import { NextResponse } from "next/server";
import { CITIES } from "@/demo/fixture";

// The loading screen's very first poll can run before the demo script takes over fetch. Say "still going";
// public/v11/demo.js answers every later poll with its own timed progress. Nothing is priced.
export function GET() {
  return NextResponse.json({ state: "running", proceed: false, reason: "running", flights: "pending", cities: CITIES.map((c) => ({ name: c.name, state: "pending" })) });
}
