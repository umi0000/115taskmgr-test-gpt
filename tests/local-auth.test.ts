import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { findLocalCredential } from "../src/db/auth-repository";
import { authenticateLocalUser, changeLocalPassword } from "../src/worker/auth/password";

describe("local password authentication", () => {
  it("logs in with admin/admin, forces a change, and invalidates the default password", async () => {
    const credential = await findLocalCredential(env.DB, "admin");
    expect(credential?.user.mustChangePassword).toBe(true);

    const user = await authenticateLocalUser(env.DB, "admin", "admin");
    expect(user.id).toBe("local-admin");
    await expect(authenticateLocalUser(env.DB, "admin", "wrong-password")).rejects.toMatchObject({ status: 401 });

    await changeLocalPassword(env.DB, user, "admin", "new-admin-password");
    const updated = await authenticateLocalUser(env.DB, "admin", "new-admin-password");
    expect(updated.mustChangePassword).toBe(false);
    await expect(authenticateLocalUser(env.DB, "admin", "admin")).rejects.toMatchObject({ status: 401 });
  });
});
