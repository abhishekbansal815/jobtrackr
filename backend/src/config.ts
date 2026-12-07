/** All runtime settings come from environment variables (12-factor). */
function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing environment variable ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === "production";

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/jobtrackr",
  dbSsl: process.env.DB_SSL === "true",
  // In production a real secret is mandatory; locally a dev default keeps setup to zero steps.
  jwtSecret: required("JWT_SECRET", isProd ? undefined : "dev-only-secret-change-me-please-32chars"),
  jwtExpiresIn: "7d",
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173").split(",").map((s) => s.trim()),
};
