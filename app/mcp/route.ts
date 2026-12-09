import { makeMcpRoute } from "@/lib/agent/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const { route, preflight } = makeMcpRoute();
export { route as GET, route as POST, route as DELETE, preflight as OPTIONS };
