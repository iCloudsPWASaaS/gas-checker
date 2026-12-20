import "server-only";

export const env = {
  get siteUrl() {
    return process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  },
  get databaseUrl() {
    return process.env.DATABASE_URL || "";
  },
  get schema() {
    return process.env.DB_SCHEMA || process.env.NEXT_PUBLIC_SUPABASE_SCHEMA || "gas-checker";
  },
  // legacy supabase (optional now)
  get supabaseUrl() {
    return process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  },
  get supabaseKey() {
    return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  },
  get serviceRoleKey() {
    return process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  },
  get storageBucket() {
    return process.env.S3_BUCKET || process.env.SUPABASE_STORAGE_BUCKET || "gas-checker";
  },
  get s3Endpoint() { return process.env.S3_ENDPOINT || ""; },
  get s3Region() { return process.env.S3_REGION || "us-east-1"; },
  get s3Bucket() { return process.env.S3_BUCKET || "gas-checker"; },
  get s3AccessKeyId() { return process.env.S3_ACCESS_KEY_ID || ""; },
  get s3SecretAccessKey() { return process.env.S3_SECRET_ACCESS_KEY || ""; },
  get s3PublicUrl() { return process.env.S3_PUBLIC_URL || ""; },
  get storageDir() { return process.env.STORAGE_DIR || "./storage"; },
  get trialDays() {
    const value = Number(process.env.TRIAL_DAYS || 30);
    return Number.isFinite(value) && value > 0 ? value : 30;
  },
  get autoConfirm() {
    return (process.env.AUTH_AUTO_CONFIRM || "true") !== "false";
  },
  get allowDevSubscription() {
    return (process.env.ALLOW_DEV_SUBSCRIPTION || "true") !== "false";
  },
  get adminEmails() {
    return (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
  },
  get adminPassword() {
    return process.env.ADMIN_PASSWORD || "";
  },
  get adminSessionSecret() {
    return process.env.ADMIN_SESSION_SECRET || "gas-checker-dev-secret";
  },
  get stripeSecret() {
    return process.env.STRIPE_SECRET_KEY || "";
  },
  get stripeWebhookSecret() {
    return process.env.STRIPE_WEBHOOK_SECRET || "";
  },
  get googlePlacesKey() {
    return process.env.NEXT_PUBLIC_GOOGLE_PLACES_API_KEY || "";
  },
  get stripePrices() {
    return {
      starter: {
        monthly: process.env.STRIPE_PRICE_STARTER_MONTHLY || "",
        yearly: process.env.STRIPE_PRICE_STARTER_YEARLY || "",
      },
      pro: {
        monthly: process.env.STRIPE_PRICE_PRO_MONTHLY || "",
        yearly: process.env.STRIPE_PRICE_PRO_YEARLY || "",
      },
      business: {
        monthly: process.env.STRIPE_PRICE_BUSINESS_MONTHLY || "",
        yearly: process.env.STRIPE_PRICE_BUSINESS_YEARLY || "",
      },
    } as Record<string, { monthly: string; yearly: string }>;
  },
};

export function isStripeEnabled() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}
