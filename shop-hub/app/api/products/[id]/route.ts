import { handle } from "@/lib/handle";
import { HttpError, readJson } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { getStore } from "@/lib/store";
import { parseProductPatch } from "@/lib/validate";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await context.params;
    if (!UUID.test(id)) throw new HttpError(404, "Product not found");
    const user = await requireUser();
    const product = await getStore().updateProduct(user, id, parseProductPatch(await readJson(request)));
    if (!product) throw new HttpError(404, "Product not found");
    return Response.json({ product });
  });
}

export function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await context.params;
    if (!UUID.test(id)) throw new HttpError(404, "Product not found");
    const user = await requireUser();
    const removed = await getStore().deleteProduct(user, id);
    if (!removed) throw new HttpError(404, "Product not found");
    return Response.json({ ok: true });
  });
}
