import type { CurrentUser, Role, UserStatus } from "../shared/types";
import { nowIso } from "../shared/ids";

export interface DbUser extends CurrentUser {
  status: UserStatus;
  lastLoginAt: string | null;
}

interface UserRow {
  id: string;
  keycloak_sub: string;
  email: string;
  display_name: string;
  role: Role;
  status: UserStatus;
  last_login_at: string | null;
  must_change_password: number;
}

function toUser(row: UserRow): DbUser {
  return {
    id: row.id,
    keycloakSub: row.keycloak_sub,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    lastLoginAt: row.last_login_at,
    mustChangePassword: row.must_change_password === 1,
  };
}

export async function findUserById(db: D1Database, id: string): Promise<DbUser | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.keycloak_sub, u.email, u.display_name, u.role, u.status, u.last_login_at,
              COALESCE(lc.must_change_password, 0) AS must_change_password
       FROM users u LEFT JOIN local_credentials lc ON lc.user_id = u.id
       WHERE u.id = ?1`,
    )
    .bind(id)
    .first<UserRow>();
  return row ? toUser(row) : null;
}

export async function upsertOidcUser(
  db: D1Database,
  input: { keycloakSub: string; email: string; displayName: string; role: Role },
): Promise<DbUser> {
  const id = crypto.randomUUID();
  const now = nowIso();
  await db
    .prepare(
      `INSERT INTO users (id, keycloak_sub, email, display_name, role, last_login_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
       ON CONFLICT(keycloak_sub) DO UPDATE SET
         email = excluded.email,
         display_name = excluded.display_name,
         role = excluded.role,
         last_login_at = excluded.last_login_at,
         updated_at = excluded.updated_at`,
    )
    .bind(id, input.keycloakSub, input.email, input.displayName, input.role, now)
    .run();

  const row = await db
    .prepare(
      `SELECT u.id, u.keycloak_sub, u.email, u.display_name, u.role, u.status, u.last_login_at,
              COALESCE(lc.must_change_password, 0) AS must_change_password
       FROM users u LEFT JOIN local_credentials lc ON lc.user_id = u.id
       WHERE u.keycloak_sub = ?1`,
    )
    .bind(input.keycloakSub)
    .first<UserRow>();

  if (!row) throw new Error("OIDC user upsert returned no user");
  return toUser(row);
}
export async function findLocalCredential(
  db: D1Database,
  username: string,
): Promise<{ user: DbUser; passwordHash: string } | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.keycloak_sub, u.email, u.display_name, u.role, u.status, u.last_login_at,
              lc.password_hash, lc.must_change_password
       FROM local_credentials lc JOIN users u ON u.id = lc.user_id
       WHERE lc.username = ?1`,
    )
    .bind(username)
    .first<LocalCredentialRow>();
  return row ? { user: toUser(row), passwordHash: row.password_hash } : null;
}

export async function updateLocalPassword(db: D1Database, userId: string, passwordHash: string): Promise<void> {
  const result = await db
    .prepare(
      `UPDATE local_credentials
       SET password_hash = ?1, must_change_password = 0, updated_at = ?2
       WHERE user_id = ?3`,
    )
    .bind(passwordHash, nowIso(), userId)
    .run();
  if (result.meta.changes !== 1) throw new Error("Local credential not found");
}


interface SessionUserRow extends UserRow {
  token_hash: string;
}

interface LocalCredentialRow extends UserRow {
  password_hash: string;
}

export async function createSession(
  db: D1Database,
  input: { tokenHash: string; userId: string; expiresAt: string },
): Promise<void> {
  await db
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?1, ?2, ?3)")
    .bind(input.tokenHash, input.userId, input.expiresAt)
    .run();
}

export async function findSessionUser(db: D1Database, tokenHash: string): Promise<DbUser | null> {
  const row = await db
    .prepare(
      `SELECT s.token_hash, u.id, u.keycloak_sub, u.email, u.display_name, u.role, u.status, u.last_login_at,
              COALESCE(lc.must_change_password, 0) AS must_change_password
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN local_credentials lc ON lc.user_id = u.id
       WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
    )
    .bind(tokenHash, nowIso())
    .first<SessionUserRow>();
  return row ? toUser(row) : null;
}

export async function touchSession(db: D1Database, tokenHash: string, expiresAt: string): Promise<void> {
  await db
    .prepare("UPDATE sessions SET last_seen_at = ?2, expires_at = ?3 WHERE token_hash = ?1")
    .bind(tokenHash, nowIso(), expiresAt)
    .run();
}

export async function deleteSession(db: D1Database, tokenHash: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(tokenHash).run();
}
