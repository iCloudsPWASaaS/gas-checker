import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, handleRoute, ok, parseBody } from "@/lib/api";
import { publicUser, safeGetAccount } from "@/lib/auth-service";
import { loginSchema } from "@/lib/validation";
import { signInUser, createSession } from "@/lib/local-auth";

export async function POST(request: Request) {
  return handleRoute(async () => {
    const input = loginSchema.parse(await parseBody(request));
    const res = await signInUser(input.email, input.password);
    if (res.error || !res.user) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    }
    await createSession(res.user.id);
    const { account, warning } = await safeGetAccount(res.user, createAdminClient());
    return ok({
      user: publicUser(res.user),
      account,
      warning: warning || null,
    });
  });
}
