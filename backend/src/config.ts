/** All runtime settings come from environment variables (12-factor). */
function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing environment variable ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === "production";

export const config = {
  port: Number(process.env.PORT ?? 4000),
  // In production a missing DATABASE_URL must stop the boot with a clear error,
  // not quietly fall back to localhost and fail on the first request.
  databaseUrl: required("DATABASE_URL", isProd ? undefined : "postgres://postgres:postgres@localhost:5432/jobtrackr"),
  dbSsl: process.env.DB_SSL === "true",
  // In production a real secret is mandatory; locally a dev default keeps setup to zero steps.
  jwtSecret: required("JWT_SECRET", isProd ? undefined : "dev-only-secret-change-me-please-32chars"),
  jwtExpiresIn: "7d",
  // Optional: without a key the job-description matcher reports itself as not configured; nothing else is affected.
  groqApiKey: process.env.GROQ_API_KEY ?? "",
  groqBaseUrl: process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1",
  // Groq retires models regularly; GROQ_MODEL lets the deploy switch without a code change.
  groqModel: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b",
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173").split(",").map((s) => s.trim()),
};
