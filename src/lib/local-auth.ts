/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-ts-comment */
﻿import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { createDbClient } from "@/lib/db";

const COOKIE = "gc_session";
const SESSION_DAYS = 30;

type SessionUser = { id: string; email: string; full_name: string | null; company_name: string | null; phone: string | null; email_confirmed_at: string | null; created_at: string; user_metadata: Record<string, unknown> };

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const out = scryptSync(password, salt, 64);
  const buf = Buffer.from(hash, "hex");
  return buf.length === out.length && timingSafeEqual(buf, out);
}
function makeToken() { return randomBytes(32).toString("base64url"); }
function hashToken(token: string) { return createHmac("sha256", env.adminSessionSecret || "gas-checker").update(token).digest("hex"); }

export async function createSession(userId: string) {
  const db = createDbClient();
  const token = makeToken();
  const token_hash = hashToken(token);
  const expires_at = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.from("sessions").insert({ user_id: userId, token_hash, expires_at });
  const jar = await cookies();
  jar.set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: SESSION_DAYS * 86400 });
  return { token, expires_at };
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    const db = createDbClient();
    await db.from("sessions").delete().eq("token_hash", hashToken(token));
  }
  jar.set(COOKIE, "", { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 0 });
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const db = createDbClient();
  const { data: session } = await db.from("sessions").select("*").eq("token_hash", hashToken(token)).maybeSingle();
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    await db.from("sessions").delete().eq("id", session.id);
    return null;
  }
  const { data: user } = await db.from("users").select("*").eq("id", session.user_id).maybeSingle();
  if (!user) return null;
  return toSessionUser(user);
}

export async function getSessionUserFromBearer(request: Request): Promise<SessionUser | null> {
  const auth = request.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const token = m[1].trim();
  // try as session token (opaque)
  const db = createDbClient();
  const { data: session } = await db.from("sessions").select("*").eq("token_hash", hashToken(token)).maybeSingle();
  if (session) {
    if (new Date(session.expires_at).getTime() < Date.now()) return null;
    const { data: user } = await db.from("users").select("*").eq("id", session.user_id).maybeSingle();
    if (!user) return null;
    return toSessionUser(user);
  }
  // try as signed access token (HMAC)
  const userId = verifyAccessToken(token);
  if (!userId) return null;
  const { data: user } = await db.from("users").select("*").eq("id", userId).maybeSingle();
  return user ? toSessionUser(user) : null;
}

function toSessionUser(user: any): SessionUser {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name || null,
    company_name: user.company_name || null,
    phone: user.phone || null,
    email_confirmed_at: user.email_confirmed_at || null,
    created_at: user.created_at,
    user_metadata: { full_name: user.full_name || null, company_name: user.company_name || null, phone: user.phone || null },
  };
}

export async function signUpUser(input: { email: string; password: string; full_name: string; company_name?: string | null; phone?: string | null }) {
  const db = createDbClient();
  const email = input.email.trim().toLowerCase();
  const { data: existing } = await db.from("users").select("id").eq("email", email).maybeSingle();
  if (existing) return { error: { code: "email_exists", message: "An account with this email already exists." }, user: null };
  const password_hash = hashPassword(input.password);
  const { data, error } = await db.from("users").insert({
    email,
    password_hash,
    full_name: input.full_name,
    company_name: input.company_name || null,
    phone: input.phone || null,
    email_confirmed_at: new Date().toISOString(),
  }).select("*").single();
  if (error || !data) return { error: error || { message: "Could not create user" }, user: null };
  // also create profile/settings/subscription rows (ensureProvisioned will also do it, but be safe)
  return { error: null, user: toSessionUser(data) };
}

export async function signInUser(email: string, password: string) {
  const db = createDbClient();
  const { data: user } = await db.from("users").select("*").eq("email", email.trim().toLowerCase()).maybeSingle();
  if (!user || !verifyPassword(password, user.password_hash)) {
    return { error: { message: "Invalid login credentials" }, user: null };
  }
  return { error: null, user: toSessionUser(user) };
}

export function signAccessToken(userId: string) {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60; // 1h
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp })).toString("base64url");
  const sig = createHmac("sha256", env.adminSessionSecret || "gas-checker").update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
export function verifyAccessToken(token: string): string | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", env.adminSessionSecret || "gas-checker").update(payload).digest("base64url");
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.sub || null;
  } catch { return null; }
}

export async function issueRefreshToken(userId: string) {
  const db = createDbClient();
  const token = makeToken();
  const token_hash = hashToken(token);
  const expires_at = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.from("sessions").insert({ user_id: userId, token_hash, expires_at });
  return { refresh_token: token, expires_in: 3600, access_token: signAccessToken(userId) };
}

export async function refreshAccessToken(refreshToken: string) {
  const db = createDbClient();
  const token_hash = hashToken(refreshToken);
  const { data: session } = await db.from("sessions").select("*").eq("token_hash", token_hash).maybeSingle();
  if (!session) return { error: { message: "Invalid refresh token" }, session: null, user: null };
  if (new Date(session.expires_at).getTime() < Date.now()) return { error: { message: "Refresh token expired" }, session: null, user: null };
  const { data: user } = await db.from("users").select("*").eq("id", session.user_id).maybeSingle();
  if (!user) return { error: { message: "User not found" }, session: null, user: null };
  return { error: null, session: { access_token: signAccessToken(user.id), refresh_token: refreshToken, expires_in: 3600, token_type: "bearer" }, user: toSessionUser(user) };
}

export function publicUser(user: any) {
  return { id: user.id, email: user.email, email_confirmed_at: user.email_confirmed_at || null, user_metadata: user.user_metadata || {}, created_at: user.created_at };
}
