import { findLocalCredential, updateLocalPassword, type DbUser } from "../../db/auth-repository";
import { ApiError } from "../errors";

const HASH_ALGORITHM = "SHA-256";
const ITERATIONS = 310_000;
const KEY_LENGTH = 256;

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeBase64Url(value: string): Uint8Array {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBuffer, iterations, hash: HASH_ALGORITHM },
    key,
    KEY_LENGTH,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2_sha256$${ITERATIONS}$${encodeBase64Url(salt)}$${encodeBase64Url(hash)}`;
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  const [algorithm, iterationText, saltText, hashText] = encodedHash.split("$");
  if (algorithm !== "pbkdf2_sha256" || !iterationText || !saltText || !hashText) return false;
  const iterations = Number(iterationText);
  if (!Number.isSafeInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) return false;
  try {
    const actual = await derive(password, decodeBase64Url(saltText), iterations);
    return equalBytes(actual, decodeBase64Url(hashText));
  } catch {
    return false;
  }
}

export async function authenticateLocalUser(
  db: D1Database,
  username: string,
  password: string,
): Promise<DbUser> {
  const credential = await findLocalCredential(db, username);
  if (!credential || credential.user.status !== "active" || !(await verifyPassword(password, credential.passwordHash))) {
    throw new ApiError(401, "invalid_credentials", "账号或密码错误");
  }
  return credential.user;
}

export async function changeLocalPassword(
  db: D1Database,
  user: DbUser,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const credential = await findLocalCredential(db, "admin");
  if (!credential || credential.user.id !== user.id || !(await verifyPassword(currentPassword, credential.passwordHash))) {
    throw new ApiError(401, "invalid_password", "当前密码错误");
  }
  await updateLocalPassword(db, user.id, await hashPassword(newPassword));
}
