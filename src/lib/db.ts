/* eslint-disable @typescript-eslint/no-explicit-any */
import { Pool } from "pg";
import { env } from "@/lib/env";

let pool: Pool | null = null;
function getPool() {
  if (!pool) {
    const cs = env.databaseUrl;
    const useSsl = /[?&]sslmode=(require|prefer|verify-ca|verify-full)/i.test(cs) || /[?&]ssl=true/i.test(cs) || /sslmode=require/i.test(cs);
    const disabled = /[?&]sslmode=disable/i.test(cs);
    const clean = cs.replace(/([?&])sslmode=[^&]*(&?)/g, (_m, p1, p2) => (p1 === "?" && p2 ? "?" : p2 ? p1 : "")).replace(/[?&]$/, "");
    pool = new Pool({
      connectionString: clean,
      ...(disabled ? {} : useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
  }
  return pool;
}

function qi(name: string) {
  if (!/^[a-zA-Z0-9_.\-]+$/.test(name)) throw new Error("Invalid identifier: " + name);
  return name.split(".").map((p) => `"${p}"`).join(".");
}

type Filter = { op: string; col: string; val: any };
type Order = { col: string; asc: boolean };

class QueryBuilder {
  private table: string;
  private mode: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private cols = "*";
  private filters: Filter[] = [];
  private orders: Order[] = [];
  private limitN?: number;
  private payload: any = null;
  private onConflict?: string;
  private ignoreDuplicates = false;
  private wantSingle = false;
  private wantMaybeSingle = false;
  private returnData = false;

  constructor(table: string) { this.table = table; }
  select(cols = "*") {
    if (this.mode === "insert" || this.mode === "update" || this.mode === "delete" || this.mode === "upsert") {
      this.returnData = true; this.cols = cols; return this;
    }
    this.mode = "select"; this.cols = cols; return this;
  }
  insert(payload: any) { this.mode = "insert"; this.payload = payload; return this; }
  update(payload: any) { this.mode = "update"; this.payload = payload; return this; }
  upsert(payload: any, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.mode = "upsert"; this.payload = payload; this.onConflict = opts?.onConflict; this.ignoreDuplicates = !!opts?.ignoreDuplicates; return this;
  }
  delete() { this.mode = "delete"; return this; }
  eq(col: string, val: any) { this.filters.push({ op: "eq", col, val }); return this; }
  neq(col: string, val: any) { this.filters.push({ op: "neq", col, val }); return this; }
  gt(col: string, val: any) { this.filters.push({ op: "gt", col, val }); return this; }
  gte(col: string, val: any) { this.filters.push({ op: "gte", col, val }); return this; }
  lt(col: string, val: any) { this.filters.push({ op: "lt", col, val }); return this; }
  lte(col: string, val: any) { this.filters.push({ op: "lte", col, val }); return this; }
  in(col: string, vals: any[]) { this.filters.push({ op: "in", col, val: vals }); return this; }
  is(col: string, val: any) { this.filters.push({ op: "is", col, val }); return this; }
  order(col: string, opts?: { ascending?: boolean }) { this.orders.push({ col, asc: opts?.ascending !== false }); return this; }
  limit(n: number) { this.limitN = n; return this; }
  range() { return this; }
  single() { this.wantSingle = true; this.limitN = 1; return this; }
  maybeSingle() { this.wantMaybeSingle = true; this.limitN = 1; return this; }

  private where(params: any[]) {
    if (this.filters.length === 0) return "";
    const parts = this.filters.map((f) => {
      if (["eq","neq","gt","gte","lt","lte"].includes(f.op)) {
        const map: any = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
        params.push(f.val); return `${qi(f.col)} ${map[f.op]} $${params.length}`;
      }
      if (f.op === "is") return f.val === null ? `${qi(f.col)} IS NULL` : `${qi(f.col)} IS NOT NULL`;
      if (f.op === "in") {
        const vals = Array.isArray(f.val) ? f.val : [];
        if (vals.length === 0) return "FALSE";
        const ph = vals.map((v) => { params.push(v); return `$${params.length}`; });
        return `${qi(f.col)} IN (${ph.join(",")})`;
      }
      throw new Error("Unsupported op " + f.op);
    });
    return " WHERE " + parts.join(" AND ");
  }
  private orderBy() {
    if (this.orders.length === 0) return "";
    return " ORDER BY " + this.orders.map((o) => `${qi(o.col)} ${o.asc ? "ASC" : "DESC"}`).join(", ");
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.exec().then(onfulfilled as any, onrejected as any);
  }

  private async exec(): Promise<any> {
    const pool = getPool();
    const params: any[] = [];
    try {
      let sql = "";
      const table = qi(`${env.schema}.${this.table}`);
      if (this.mode === "select") {
        sql = `SELECT ${this.cols === "*" ? "*" : this.cols.split(",").map((c)=>qi(c.trim())).join(",")} FROM ${table}${this.where(params)}${this.orderBy()}`;
        if (this.limitN) { params.push(this.limitN); sql += ` LIMIT $${params.length}`; }
      } else if (this.mode === "insert") {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
        const cols = Object.keys(rows[0] || {});
        const values: string[] = [];
        for (const row of rows) {
          const ph = cols.map((c) => { params.push(row[c] === undefined ? null : row[c]); return `$${params.length}`; });
          values.push(`(${ph.join(",")})`);
        }
        sql = `INSERT INTO ${table} (${cols.map(qi).join(",")}) VALUES ${values.join(",")}${this.returnData ? " RETURNING *" : ""}`;
      } else if (this.mode === "upsert") {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
        const cols = Object.keys(rows[0] || {});
        const values: string[] = [];
        for (const row of rows) {
          const ph = cols.map((c) => { params.push(row[c] === undefined ? null : row[c]); return `$${params.length}`; });
          values.push(`(${ph.join(",")})`);
        }
        const conflictCols = (this.onConflict || "id").split(",").map((c)=>c.trim());
        const conflict = ` ON CONFLICT (${conflictCols.map(qi).join(",")})`;
        const action = this.ignoreDuplicates ? " DO NOTHING" : ` DO UPDATE SET ${cols.filter(c=>!conflictCols.includes(c)).map(c=>`${qi(c)} = EXCLUDED.${qi(c)}`).join(", ") || `${qi(conflictCols[0])} = EXCLUDED.${qi(conflictCols[0])}`}`;
        sql = `INSERT INTO ${table} (${cols.map(qi).join(",")}) VALUES ${values.join(",")}${conflict}${action}${this.returnData ? " RETURNING *" : ""}`;
      } else if (this.mode === "update") {
        const entries = Object.entries(this.payload || {});
        if (entries.length === 0) return { data: this.returnData ? [] : null, error: null };
        const sets = entries.map(([k, v]) => { params.push(v === undefined ? null : v); return `${qi(k)} = $${params.length}`; });
        sql = `UPDATE ${table} SET ${sets.join(", ")}${this.where(params)}${this.returnData ? " RETURNING *" : ""}`;
      } else if (this.mode === "delete") {
        sql = `DELETE FROM ${table}${this.where(params)}${this.returnData ? " RETURNING *" : ""}`;
      }

      const res = await pool.query(sql, params);
      let data: any = res.rows;
      if (this.wantMaybeSingle) data = res.rows[0] ?? null;
      else if (this.wantSingle) {
        if (!res.rows[0]) return { data: null, error: { message: "No rows", code: "PGRST116" } };
        data = res.rows[0];
      }
      if (!this.returnData && this.mode !== "select") {
        return { data: null, error: null, count: res.rowCount };
      }
      return { data, error: null, count: res.rowCount };
    } catch (e: any) {
      return { data: this.wantMaybeSingle ? null : (this.wantSingle ? null : null), error: { message: e.message, code: e.code, details: e.detail } };
    }
  }
}

export function createDbClient(): any {
  return {
    from(table: string) { return new QueryBuilder(table) as any; },
    storage: null as any,
    auth: null as any,
  };
}
export type DbClient = any;
