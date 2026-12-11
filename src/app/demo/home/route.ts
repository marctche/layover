import { loadDemo, renderDemoPage } from "@/demo/page";

// The demo trips home: the v11 home page with the demo trip and two samples. No sign-in, no database.
export async function GET() {
  const { state, payload } = await loadDemo();
  return renderDemoPage("home", state, payload);
}
