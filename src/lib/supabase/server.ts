/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-ts-comment */
﻿import { cookies } from "next/headers";
import { getSessionUser } from "@/lib/local-auth";

// Compatibility wrapper: returns an object with auth.getUser()/getSession() like supabase server client.
export async function createSupabaseServerClient() {
  return {
    auth: {
      async getUser() {
        const user = await getSessionUser();
        if (!user) return { data: { user: null }, error: null };
        // shape like supabase user
        return { data: { user }, error: null };
      },
      async getSession() {
        const user = await getSessionUser();
        if (!user) return { data: { session: null }, error: null };
        return { data: { session: { access_token: "cookie", user } }, error: null };
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const { signInUser, createSession } = await import("@/lib/local-auth");
        const res = await signInUser(email, password);
        if (res.error || !res.user) return { data: { user: null, session: null }, error: res.error || { message: "Invalid login" } };
        await createSession(res.user.id);
        return { data: { user: res.user, session: { access_token: "cookie" } }, error: null };
      },
      async exchangeCodeForSession(_code: string) {
        return { data: {}, error: null };
      },
      async signOut() {
        const { destroySession } = await import("@/lib/local-auth");
        await destroySession();
        return { error: null };
      },
    },
  } as any;
}
