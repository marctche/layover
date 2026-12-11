import { loadDemo, renderDemoPage } from "@/demo/page";

// The loading screen after setup. Its progress is simulated in the browser; no price is fetched.
export async function GET() {
  const { state, payload } = await loadDemo();
  return renderDemoPage("pricing", state, payload);
}
