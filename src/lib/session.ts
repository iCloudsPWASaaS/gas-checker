/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-ts-comment */
﻿import { redirect } from "next/navigation";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import { getAccount, type Account } from "@/lib/account";
import { isDbNotReady } from "@/lib/api";
import { getSessionUser } from "@/lib/local-auth";

export type WebSession = {
  user: any;
  admin: AdminClient;
  account: Account | null;
  dbError: string | null;
};

export async function getWebSession(): Promise<WebSession | null> {
  const user = await getSessionUser();
  if (!user) return null;

  const admin = createAdminClient();
  try {
    const account = await getAccount(user, admin);
    return { user, admin, account, dbError: null };
  } catch (error) {
    if (isDbNotReady(error)) {
      return {
        user,
        admin,
        account: null,
        dbError: "The gas-checker database schema is not ready on the configured Postgres server.",
      };
    }
    throw error;
  }
}

export async function requireWebSession(): Promise<WebSession> {
  const session = await getWebSession();
  if (!session) redirect("/login");
  return session;
}

export function displayName(session: WebSession) {
  const profile = session.account?.profile as Record<string, unknown> | undefined;
  const name = profile?.full_name;
  if (typeof name === "string" && name.trim()) return name;
  const metadata = session.user.user_metadata as Record<string, unknown> | undefined;
  const metaName = metadata?.full_name;
  if (typeof metaName === "string" && metaName.trim()) return metaName;
  return session.user.email || "Gas Engineer";
}

export function companyName(session: WebSession) {
  const settings = session.account?.settings as Record<string, unknown> | undefined;
  const profile = session.account?.profile as Record<string, unknown> | undefined;
  const value = settings?.company_name || profile?.company_name;
  return typeof value === "string" && value.trim() ? value : "Gas Checker";
}
