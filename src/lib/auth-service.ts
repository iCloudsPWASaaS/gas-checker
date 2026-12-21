/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-ts-comment */
﻿import { createDbClient } from "@/lib/db";
import { getAccount, type Account, type PlanRecord } from "@/lib/account";
import { ApiError, isDbNotReady } from "@/lib/api";
import { getPlatformSettings } from "@/lib/platform-settings";
import { PLAN_SEEDS, TRIAL_PLAN_ID } from "@/lib/plans";
import { signUpUser, signInUser, signAccessToken, issueRefreshToken, refreshAccessToken, publicUser as pub } from "@/lib/local-auth";

export type SignupInput = {
  email: string;
  password: string;
  full_name: string;
  company_name?: string | null;
  phone?: string | null;
};

export type AuthPayload = {
  user: {
    id: string;
    email: string | null;
    email_confirmed_at: string | null;
    user_metadata: Record<string, unknown>;
    created_at: string;
  };
  account: Account | null;
  warning?: string;
};

export function publicUser(user: any) {
  return pub(user);
}

export async function safeGetAccount(user: any, admin: any) {
  try {
    const account = await getAccount(user, admin);
    return { account, warning: undefined as string | undefined };
  } catch (error) {
    if (isDbNotReady(error)) {
      return {
        account: null,
        warning: "Account created, but the database schema is not ready. Run migrations and try again.",
      };
    }
    throw error;
  }
}

export async function createAccount(input: SignupInput) {
  const admin = createDbClient() as any;
  const platform = await getPlatformSettings(admin);
  if (!platform.signup_enabled) {
    throw new ApiError(403, "SIGNUP_DISABLED", "New account signups are currently disabled.");
  }

  const res = await signUpUser(input);
  if (res.error || !res.user) {
    const msg = res.error?.message || "Could not create account";
    if (res.error?.code === "email_exists" || /exists/i.test(msg)) {
      throw new ApiError(409, "EMAIL_IN_USE", "An account with this email already exists.");
    }
    throw new ApiError(400, "AUTH_ERROR", msg);
  }

  const { account, warning } = await safeGetAccount(res.user, admin);
  return { user: res.user, account, warning, admin };
}

export function createAnonClient() {
  // compat shim used by old code paths; prefer local-auth functions
  return {
    auth: {
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const res = await signInUser(email, password);
        if (res.error || !res.user) return { data: { user: null, session: null }, error: res.error };
        const tokens = await issueRefreshToken(res.user.id);
        return { data: { user: res.user, session: { ...tokens, token_type: "bearer" } }, error: null };
      },
      async refreshSession({ refresh_token }: { refresh_token: string }) {
        const res = await refreshAccessToken(refresh_token);
        if (res.error || !res.session || !res.user) return { data: { user: null, session: null }, error: res.error };
        return { data: { user: res.user, session: res.session }, error: null };
      },
    },
  } as any;
}

export async function signInWithPassword(email: string, password: string) {
  const res = await signInUser(email, password);
  if (res.error || !res.user) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
  }
  const admin = createDbClient() as any;
  const { account, warning } = await safeGetAccount(res.user, admin);
  const tokens = await issueRefreshToken(res.user.id);
  return { session: { ...tokens, token_type: "bearer" }, user: res.user, account, warning, admin };
}

export async function refreshSession(refreshToken: string) {
  const res = await refreshAccessToken(refreshToken);
  if (res.error || !res.session || !res.user) {
    throw new ApiError(401, "INVALID_REFRESH_TOKEN", res.error?.message || "Could not refresh session.");
  }
  const admin = createDbClient() as any;
  const { account, warning } = await safeGetAccount(res.user, admin);
  return { session: res.session, user: res.user, account, warning };
}

export function getPublicPlans() {
  return PLAN_SEEDS.map((plan) => ({
    ...plan,
    is_trial_plan: plan.id === TRIAL_PLAN_ID,
  }));
}

export function authTokenPayload(result: {
  session: { access_token: string; refresh_token: string; expires_in: number; token_type: string };
  user: any;
  account: Account | null;
  warning?: string;
}) {
  return {
    access_token: result.session.access_token,
    refresh_token: result.session.refresh_token,
    expires_in: result.session.expires_in,
    token_type: result.session.token_type,
    user: publicUser(result.user),
    account: result.account,
    trial: result.account?.subscription
      ? {
          status: result.account.subscription.status,
          plan_id: result.account.subscription.plan_id,
          trial_end: result.account.subscription.trial_end,
          days_left: result.account.trial_days_left,
          active: result.account.subscription_active,
        }
      : null,
    warning: result.warning || null,
  };
}

export async function loadPlans(admin: any): Promise<PlanRecord[]> {
  const { data, error } = await admin.from("plans").select("*").eq("is_active", true).order("sort_order");
  if (error || !data || data.length === 0) {
    return getPublicPlans();
  }
  return data as PlanRecord[];
}
