import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import type { Env } from "../index";
import { beginLogin, finishLogin } from "../auth/oidc";
import { authenticateLocalUser } from "../auth/password";
import { establishSession, logout } from "../auth/session";
import { passwordLoginSchema } from "../../shared/auth-schemas";

export const authRoutes = new Hono<{ Bindings: Env }>();

authRoutes.get("/login", (c) => beginLogin(c));
authRoutes.get("/callback", (c) => finishLogin(c));
authRoutes.post("/logout", async (c) => {
  await logout(c);
  return c.json({ ok: true });
});

authRoutes.post("/password/login", zValidator("json", passwordLoginSchema), async (c) => {
  const input = c.req.valid("json");
  const user = await authenticateLocalUser(c.env.DB, input.username, input.password);
  await establishSession(c, user);
  return c.json({ ok: true, mustChangePassword: user.mustChangePassword });
});
