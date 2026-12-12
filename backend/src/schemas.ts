import { z } from "zod";

export const STATUSES = ["wishlist", "applied", "screening", "interview", "offer", "rejected", "ghosted"] as const;
export type Status = (typeof STATUSES)[number];

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export const loginSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1),
});

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const applicationInput = z.object({
  company: z.string().trim().min(1, "Company is required").max(120, "Company is too long (120 characters max)"),
  role: z.string().trim().min(1, "Role is required").max(120, "Role is too long (120 characters max)"),
  status: z.enum(STATUSES, { message: `Status must be one of: ${STATUSES.join(", ")}` }).default("applied"),
  source: optionalText(60),
  job_url: z.url().max(500).optional().nullable().or(z.literal("")).transform((v) => (v ? v : null)),
  location: optionalText(120),
  salary: optionalText(60),
  notes: optionalText(4000),
  applied_on: z.iso.date("Dates must look like 2026-12-31").optional().nullable().or(z.literal("")).transform((v) => (v ? v : null)),
  next_action: optionalText(200),
  next_action_on: z.iso.date("Dates must look like 2026-12-31").optional().nullable().or(z.literal("")).transform((v) => (v ? v : null)),
});

/** "YYYY-MM-DD", used by the client to tell the server which day it is where the user is. */
export const isoDate = z.iso.date("Dates must look like 2026-12-31");

export const applicationPatch = applicationInput.partial();
