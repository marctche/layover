import { readFile } from "node:fs/promises";
import path from "node:path";

// The setup page's shared stylesheet, minus its web-font import, so the demo makes no outside requests.
export async function GET() {
  const css = await readFile(path.join(process.cwd(), "public", "v11", "pr-b-v2", "tokens.css"), "utf8");
  return new Response(css.replace(/@import url\([^)]*\);?/g, ""), { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "no-store" } });
}
