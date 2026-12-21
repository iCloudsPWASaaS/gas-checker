import { handleRoute, ok, parseBody } from "@/lib/api";
import { createAccount, publicUser } from "@/lib/auth-service";
import { createSession } from "@/lib/local-auth";
import { signupSchema } from "@/lib/validation";

export async function POST(request: Request) {
  return handleRoute(async () => {
    const input = signupSchema.parse(await parseBody(request));
    const created = await createAccount(input);
    await createSession(created.user.id);
    return ok({
      user: publicUser(created.user),
      account: created.account,
      warning: created.warning || null,
    });
  });
}
