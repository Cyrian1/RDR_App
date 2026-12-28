import type { NextRequest } from "next/server";
import { handle } from "../../../server/api";

const run = async (req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) =>
  handle(req, (await ctx.params).path.join("/"));

export { run as GET, run as POST };
