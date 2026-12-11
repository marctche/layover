import { loadDemo, renderDemoPage } from "@/demo/page";

// The real v11 setup flow. Submitting it creates nothing: the demo script fakes the save and opens the fixture trip.
export async function GET() {
  const { state, payload } = await loadDemo();
  return renderDemoPage("setup", state, payload);
}
