import { expect, test, type Page } from "@playwright/test";
import { testToken } from "../test/auth-token";

const user = { id: "reader", username: "reader", email: "reader@example.com" };

async function seedSession(page: Page, token: string, withCookie = true) {
  await page.goto("/");
  await page.evaluate(({ token, user }) => {
    localStorage.setItem("token", token);
    localStorage.setItem("user", JSON.stringify(user));
  }, { token, user });
  if (withCookie) {
    await page.context().addCookies([{ name: "token", value: token, url: page.url() }]);
  }
}

test("an expired session cannot restore the account menu or an empty library", async ({ page }) => {
  await seedSession(page, testToken(-1));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Учите слова по своим модулям" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("user"))).toBeNull();
  await expect(page.getByRole("button", { name: "Меню пользователя" })).toHaveCount(0);
  await expect(page.getByText(/Нет недавних модулей/)).toHaveCount(0);
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Вход" })).toBeVisible();
});

test("a missing cookie is restored without manual login while the token is valid", async ({ page }) => {
  const token = testToken(300);
  await seedSession(page, token, false);
  await page.reload();
  await expect(page.getByRole("link", { name: /English practice/ }).first()).toBeVisible();
  const cookie = (await page.context().cookies()).find(({ name }) => name === "token");
  expect(cookie?.value).toBe(token);
  expect(cookie!.expires - Date.now() / 1000).toBeLessThanOrEqual(301);
  expect(cookie!.expires - Date.now() / 1000).toBeGreaterThan(240);
});

test("a rejected session leads to a working login and restores modules", async ({ page }) => {
  await seedSession(page, testToken(3600, "revoked"));
  await page.reload();
  await expect(page.getByText("Сеанс завершён. Войдите снова.")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("token"))).toBeNull();
  await expect(page.getByRole("button", { name: "Меню пользователя" })).toHaveCount(0);

  await page.route("**/auth/login", route => route.fulfill({ json: { access_token: testToken(), user } }));
  await page.locator("#login-username").fill("reader");
  await page.locator("#login-password").fill("test-password");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: /English practice/ }).first()).toBeVisible();
});

test("a temporary failure does not hide modules behind an empty state or log out", async ({ page }) => {
  await seedSession(page, testToken(3600, "unavailable"));
  for (const path of ["/", "/library"]) {
    await page.goto(path);
    await expect(page.getByText(/Не удалось загрузить модули/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Меню пользователя" })).toBeVisible();
    await expect(page.getByText(/Нет недавних модулей/)).toHaveCount(0);
  }
});

test("an empty library still belongs to a signed-in user", async ({ page }) => {
  await seedSession(page, testToken(3600, "empty"));
  await page.reload();
  await expect(page.getByText(/Нет недавних модулей/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Меню пользователя" })).toBeVisible();
});
