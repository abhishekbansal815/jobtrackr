import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.js";
import { HttpError } from "./http.js";

export interface AuthUser { id: number; email: string; name: string }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: AuthUser } }
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const checkPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function signToken(user: AuthUser): string {
  return jwt.sign({ sub: String(user.id), email: user.email, name: user.name }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

/** Requires "Authorization: Bearer <jwt>" and puts the user on req.user. */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, "Missing token"));
  try {
    const p = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    req.user = { id: Number(p.sub), email: String(p.email), name: String(p.name) };
    next();
  } catch {
    next(new HttpError(401, "Invalid or expired token"));
  }
}
