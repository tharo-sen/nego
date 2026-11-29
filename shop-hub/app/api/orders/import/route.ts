import { handle } from "@/lib/handle";
import { HttpError, readJson } from "@/lib/http";
import { parseOrderCsv } from "@/lib/orders";
import { requireUser } from "@/lib/session";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const user = await requireUser();
    const type = request.headers.get("content-type") ?? "";
    let csv = "";
    if (type.includes("json")) {
      const body = await readJson(request);
      if (!body || typeof body !== "object" || !("csv" in body) || typeof body.csv !== "string") {
        throw new HttpError(400, "Expected a csv field");
      }
      csv = body.csv;
    } else {
      csv = await request.text();
    }
    const result = await getStore().importOrderCsv(user, parseOrderCsv(csv));
    return Response.json(result);
  });
}
