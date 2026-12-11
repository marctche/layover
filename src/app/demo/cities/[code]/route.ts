import { notFound } from "next/navigation";
import { renderCityPage } from "@/demo/city-page";

// A demo city page: nights, cost per person, a day band and things to do. Fixture data, no database.
export async function GET(_request: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const res = await renderCityPage(code.toUpperCase());
  if (!res) notFound();
  return res;
}
