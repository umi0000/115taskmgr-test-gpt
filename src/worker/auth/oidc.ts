import { getCookie, deleteCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Env } from "../index";
import { upsertOidcUser } from "../../db/auth-repository";
import { establishSession } from "./session";
import { ApiError } from "../errors";

const STATE_COOKIE = "studio_oidc_state";
const NONCE_COOKIE = "studio_oidc_nonce";
const VERIFIER_COOKIE = "studio_oidc_verifier";
const FLOW_TTL = 10 * 60;

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

interface TokenResponse {
  id_token?: string;
}

function issuer(env: Env): string {
  return env.KEYCLOAK_ISSUER.replace(/\/$/, "");
}

async function discovery(env: Env): Promise<Discovery> {
  const response = await fetch(`${issuer(env)}/.well-known/openid-configuration`);
  if (!response.ok) throw new ApiError(502, "oidc_discovery_failed", "无法连接统一登录服务");
  return response.json<Discovery>();
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function randomValue(size = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(size)));
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

function flowCookieOptions<E extends { Bindings: Env }>(c: Context<E>) {
  return {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax" as const,
    path: "/",
    maxAge: FLOW_TTL,
  };
}

function stringRoles(value: unknown): string[] {
  if (!value || typeof value !== "object" || !("roles" in value) || !Array.isArray(value.roles)) return [];
  return value.roles.filter((role): role is string => typeof role === "string");
}

function getRole(payload: Record<string, unknown>, clientId: string): "admin" | "member" {
  const realmRoles = stringRoles(payload.realm_access);
  const resourceAccess = payload.resource_access;
  let clientRoles: string[] = [];
  if (resourceAccess && typeof resourceAccess === "object") {
    const clientResource = Object.entries(resourceAccess).find(([key]) => key === clientId)?.[1];
    clientRoles = stringRoles(clientResource);
  }
  return realmRoles.includes("studio_admin") || clientRoles.includes("studio_admin") ? "admin" : "member";
}

export async function beginLogin<E extends { Bindings: Env }>(c: Context<E>): Promise<Response> {
  const metadata = await discovery(c.env);
  const state = randomValue();
  const nonce = randomValue();
  const verifier = randomValue(48);
  const challenge = await sha256Base64Url(verifier);
  const options = flowCookieOptions(c);
  setCookie(c, STATE_COOKIE, state, options);
  setCookie(c, NONCE_COOKIE, nonce, options);
  setCookie(c, VERIFIER_COOKIE, verifier, options);

  const url = new URL(metadata.authorization_endpoint);
  url.searchParams.set("client_id", c.env.KEYCLOAK_CLIENT_ID);
  url.searchParams.set("redirect_uri", `${c.env.PUBLIC_ORIGIN}/auth/callback`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return c.redirect(url.toString());
}

export async function finishLogin<E extends { Bindings: Env }>(c: Context<E>): Promise<Response> {
  const url = new URL(c.req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = getCookie(c, STATE_COOKIE);
  const nonce = getCookie(c, NONCE_COOKIE);
  const verifier = getCookie(c, VERIFIER_COOKIE);
  if (!code || !state || !expectedState || state !== expectedState || !nonce || !verifier) {
    throw new ApiError(400, "invalid_oidc_flow", "登录流程已失效，请重新登录");
  }

  const metadata = await discovery(c.env);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: c.env.KEYCLOAK_CLIENT_ID,
    client_secret: c.env.KEYCLOAK_CLIENT_SECRET,
    code,
    redirect_uri: `${c.env.PUBLIC_ORIGIN}/auth/callback`,
    code_verifier: verifier,
  });
  const tokenResponse = await fetch(metadata.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!tokenResponse.ok) throw new ApiError(401, "oidc_token_exchange_failed", "统一登录服务拒绝了本次登录");
  const tokens = await tokenResponse.json<TokenResponse>();
  if (!tokens.id_token) throw new ApiError(401, "missing_id_token", "统一登录服务没有返回身份令牌");

  const jwks = createRemoteJWKSet(new URL(metadata.jwks_uri));
  const verified = await jwtVerify(tokens.id_token, jwks, {
    issuer: issuer(c.env),
    audience: c.env.KEYCLOAK_CLIENT_ID,
  });
  if (verified.payload.nonce !== nonce) throw new ApiError(401, "invalid_nonce", "登录响应校验失败");

  const subject = verified.payload.sub;
  if (!subject) throw new ApiError(401, "missing_subject", "登录响应缺少用户标识");
  const email = typeof verified.payload.email === "string" ? verified.payload.email : `${subject}@keycloak.local`;
  const displayName =
    typeof verified.payload.name === "string"
      ? verified.payload.name
      : typeof verified.payload.preferred_username === "string"
        ? verified.payload.preferred_username
        : email;
  const role = getRole(verified.payload, c.env.KEYCLOAK_CLIENT_ID);
  const user = await upsertOidcUser(c.env.DB, { keycloakSub: subject, email, displayName, role });
  if (user.status !== "active") throw new ApiError(403, "user_disabled", "该成员已被停用");

  await establishSession(c, user);
  deleteCookie(c, STATE_COOKIE, { path: "/" });
  deleteCookie(c, NONCE_COOKIE, { path: "/" });
  deleteCookie(c, VERIFIER_COOKIE, { path: "/" });
  return c.redirect("/");
}
