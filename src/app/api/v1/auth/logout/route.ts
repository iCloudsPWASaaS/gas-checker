import { handleRoute, ok } from "@/lib/api";
import { destroySession } from "@/lib/local-auth";

export async function POST(_request: Request) {
  return handleRoute(async () => {
    await destroySession();
    return ok({ success: true });
  });
}
