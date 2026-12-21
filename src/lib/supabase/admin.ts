/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-ts-comment */
﻿import { createDbClient } from "@/lib/db";
import { uploadFile, getSignedDownloadUrl } from "@/lib/storage";
import { env } from "@/lib/env";

export type AdminClient = ReturnType<typeof createAdminClient>;

export function createAdminClient() {
  const db = createDbClient() as any;

  // Storage shim (supabase.storage.from(bucket).upload/createSignedUrl)
  db.storage = {
    from(bucket: string) {
      return {
        async upload(path: string, body: Buffer | Uint8Array, opts?: { contentType?: string; upsert?: boolean }) {
          try {
            await uploadFile(path, body instanceof Buffer ? body : Buffer.from(body), opts?.contentType || "application/octet-stream");
            return { data: { path }, error: null };
          } catch (e: any) {
            return { data: null, error: { message: e.message } };
          }
        },
        async createSignedUrl(path: string, expiresIn: number) {
          try {
            const url = await getSignedDownloadUrl(path, expiresIn);
            return { data: { signedUrl: url }, error: null };
          } catch (e: any) {
            return { data: null, error: { message: e.message } };
          }
        },
      };
    },
  };

  // Auth shim for server-side admin ops used in codebase
  db.auth = {
    admin: {
      async createUser(_opts: any) {
        // handled by local-auth now; keep for compatibility
        return { data: { user: null }, error: { message: "Use local auth" } };
      },
      async getUser(_token: string) {
        return { data: { user: null }, error: { message: "Use local auth" } };
      },
    },
    async getUser(_token?: string) {
      return { data: { user: null }, error: { message: "Use local auth" } };
    },
  };

  return db;
}
