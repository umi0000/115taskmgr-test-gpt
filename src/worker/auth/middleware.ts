import type { MiddlewareHandler } from "hono";
import type { Env } from "../index";
import { currentUser } from "./session";
import type { DbUser } from "../../db/auth-repository";

export type AuthVariables = { user: DbUser };

export const loadUser: MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> = async (c, next) => {
  const user = await currentUser(c);
  if (user) c.set("user", user);
  await next();
};

export function verifyOrigin(request: Request, expectedOrigin: string): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  const requestOrigin = new URL(request.url).origin;
  return origin === requestOrigin || origin === expectedOrigin;
}
