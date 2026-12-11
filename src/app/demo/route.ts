import { loadDemo, renderDemoPage } from "@/demo/page";

// The self-contained demo trip: no sign-in, no database, no price providers. See src/demo.
export async function GET() {
  const { state, payload } = await loadDemo();
  return renderDemoPage("trip", state, payload);
}
