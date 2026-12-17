import { expect, test } from "@playwright/test";

for (const viewport of [
  { name: "mobile", width: 375, height: 812 },
  { name: "desktop", width: 1440, height: 900 },
]) {
  test(`renders the SSO login surface at ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/me", async (route) => {
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ code: "unauthorized", message: "请先登录" }) });
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /让每一项工作/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /使用 Keycloak 登录/ })).toHaveAttribute("href", "/auth/login");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}
