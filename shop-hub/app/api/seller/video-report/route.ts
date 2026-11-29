import { handle } from "@/lib/handle";
import { requireUser } from "@/lib/session";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export function GET() {
  return handle(async () => Response.json(await getStore().weekReport(await requireUser())));
}
