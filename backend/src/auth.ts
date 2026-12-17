import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.js";
import type { Db } from "./db.js";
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

/**
 * Requires "Authorization: Bearer <jwt>" and puts the user on req.user.
 *
 * A valid signature isn't enough on its own: the token only names an account
 * by number, so after a database move or reset the same number could belong
 * to someone else. The account must still exist with the email the token was
 * issued for, or the session is treated as over.
 */
export function requireAuth(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return next(new HttpError(401, "Missing token"));
    let claims: jwt.JwtPayload;
    try {
      claims = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    } catch {
      return next(new HttpError(401, "Invalid or expired token"));
    }
    try {
      const { rows } = await db.query<AuthUser>("SELECT id, email, name FROM users WHERE id = $1", [Number(claims.sub)]);
      const user = rows[0];
      if (!user || user.email !== claims.email) return next(new HttpError(401, "Your session has ended. Please log in again."));
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
