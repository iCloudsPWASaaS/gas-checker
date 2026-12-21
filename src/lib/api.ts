/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-ts-comment */
﻿import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { createAdminClient, type AdminClient } from "@/lib/supabase/admin";
import { getAccount, type Account } from "@/lib/account";
import { getSessionUser, getSessionUserFromBearer } from "@/lib/local-auth";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function ok<T>(data: T, meta?: Record<string, unknown>, init?: ResponseInit) {
  return NextResponse.json({ data, error: null, meta: meta || null }, init);
}

export function fail(status: number, code: string, message: string, details?: unknown) {
  return NextResponse.json({ data: null, error: { code, message, details: details || null } }, { status });
}

export function isDbNotReady(error: unknown) {
  const candidate = error as { code?: string; message?: string; details?: string } | null;
  if (!candidate) return false;
  const text = `${candidate.code || ""} ${candidate.message || ""} ${candidate.details || ""}`.toLowerCase();
  return (
    candidate.code === "42P01" || // undefined_table
    candidate.code === "3D000" || // invalid_catalog_name
    candidate.code === "3F000" || // invalid_schema_name
    text.includes("relation") && text.includes("does not exist") ||
    text.includes("schema") && text.includes("does not exist")
  );
}

export function handleRoute<T>(handler: () => Promise<T | Response>): Promise<Response> {
  return handler()
    .then((result) => (result instanceof Response ? result : NextResponse.json(result)))
    .catch((error) => {
      if (error instanceof ApiError) {
        return fail(error.status, error.code, error.message, error.details);
      }
      if (error instanceof ZodError) {
        return fail(422, "VALIDATION_ERROR", "Please check the supplied fields.", error.flatten());
      }
      if (isDbNotReady(error)) {
        return fail(503, "DATABASE_NOT_READY", "The gas-checker database schema is not ready on the configured Postgres server.");
      }
      console.error("[api]", error);
      const message = error instanceof Error ? error.message : "Unexpected server error";
      return fail(500, "INTERNAL_ERROR", message);
    });
}

export type AuthContext = {
  user: any;
  admin: AdminClient;
  token: string | null;
};

export async function authenticate(request: Request): Promise<AuthContext> {
  const admin = createAdminClient();

  const bearerUser = await getSessionUserFromBearer(request);
  if (bearerUser) return { user: bearerUser, admin, token: "bearer" };

  const cookieUser = await getSessionUser();
  if (cookieUser) return { user: cookieUser, admin, token: "cookie" };

  throw new ApiError(401, "UNAUTHORIZED", "Sign in to continue.");
}

export async function requireAccount(request: Request): Promise<{ ctx: AuthContext; account: Account }> {
  const ctx = await authenticate(request);
  const account = await getAccount(ctx.user, ctx.admin);
  return { ctx, account };
}

export function requireActiveSubscription(account: Account) {
  if (!account.subscription_active) {
    throw new ApiError(
      402,
      "SUBSCRIPTION_REQUIRED",
      "Your free trial has ended. Choose a plan to keep using Gas Checker.",
      { subscription: account.subscription, trial_end: account.subscription?.trial_end || null },
    );
  }
}

export async function parseBody<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
}
