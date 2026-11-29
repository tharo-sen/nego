import { handle } from "@/lib/handle";
import { readJson } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { getStore } from "@/lib/store";
import { parseProductInput, parsePublishFlag } from "@/lib/validate";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handle(async () => {
    const user = await requireUser();
    const body = await readJson(request);
    const input = parseProductInput(body);
    const publish = parsePublishFlag(body);
    let product = await getStore().createProduct(user, input);
    if (publish) {
      const published = await getStore().updateProduct(user, product.id, { published: true });
      if (published) product = published;
    }
    return Response.json({ product });
  });
}
