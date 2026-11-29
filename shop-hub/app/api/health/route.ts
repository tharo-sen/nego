import { handle } from "@/lib/handle";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export function GET() {
  return handle(async () => Response.json({ storage: getStore().mode }));
}
