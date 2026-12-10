import * as flags from "country-flag-icons/string/3x2";

// Serves one flag as SVG for the stamp component. Flags never change, so the response is cached
// for a year. Public: a flag is not user data. Unknown codes are a plain 404.
export async function GET(_request: Request, ctx: RouteContext<"/api/flags/[code]">) {
  const { code } = await ctx.params;
  const svg = /^[A-Z]{2}$/.test(code) ? (flags as Record<string, string>)[code] : undefined;
  if (!svg) return new Response("Not found", { status: 404 });
  return new Response(svg, {
    headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=31536000, immutable" },
  });
}
