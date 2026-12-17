import { getCookie, deleteCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import type { Env } from "../index";
import { createSession, deleteSession, findSessionUser, touchSession, type DbUser } from "../../db/auth-repository";
import { ApiError } from "../errors";

export const SESSION_COOKIE = "__Host-studio_session";
const LOCAL_SESSION_COOKIE = "studio_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function hashToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function newSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function cookieSecure<E extends { Bindings: Env }>(c: Context<E>): boolean {
  return new URL(c.req.url).protocol === "https:";
}

function sessionCookieName<E extends { Bindings: Env }>(c: Context<E>): string {
  return cookieSecure(c) ? SESSION_COOKIE : LOCAL_SESSION_COOKIE;
}

export function setSessionCookie<E extends { Bindings: Env }>(c: Context<E>, token: string): void {
  setCookie(c, sessionCookieName(c), token, {
    httpOnly: true,
    secure: cookieSecure(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie<E extends { Bindings: Env }>(c: Context<E>): void {
  deleteCookie(c, sessionCookieName(c), { path: "/" });
}

export async function currentUser<E extends { Bindings: Env }>(c: Context<E>): Promise<DbUser | null> {
  const token = getCookie(c, sessionCookieName(c));
  if (!token) return null;
  const tokenHash = await hashToken(token);
  const user = await findSessionUser(c.env.DB, tokenHash);
  if (!user || user.status !== "active") return null;
  await touchSession(c.env.DB, tokenHash, new Date(Date.now() + SESSION_TTL_MS).toISOString());
  return user;
}

export async function requireUser<E extends { Bindings: Env }>(c: Context<E>): Promise<DbUser> {
  const user = await currentUser(c);
  if (!user) throw new ApiError(401, "unauthorized", "请先使用工作室账号登录");
  return user;
}

export async function requireUnlockedUser<E extends { Bindings: Env }>(c: Context<E>): Promise<DbUser> {
  const user = await requireUser(c);
  if (user.mustChangePassword) throw new ApiError(403, "password_change_required", "请先修改初始密码");
  return user;
}

export async function establishSession<E extends { Bindings: Env }>(c: Context<E>, user: DbUser): Promise<void> {
  const token = newSessionToken();
  await createSession(c.env.DB, {
    tokenHash: await hashToken(token),
    userId: user.id,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  });
  setSessionCookie(c, token);
}

export async function requireAdmin<E extends { Bindings: Env }>(c: Context<E>): Promise<DbUser> {
  const user = await requireUnlockedUser(c);
  if (user.role !== "admin") throw new ApiError(403, "forbidden", "只有管理员可以执行此操作");
  return user;
}

export async function logout<E extends { Bindings: Env }>(c: Context<E>): Promise<void> {
  const token = getCookie(c, sessionCookieName(c));
  if (token) await deleteSession(c.env.DB, await hashToken(token));
  clearSessionCookie(c);
}
