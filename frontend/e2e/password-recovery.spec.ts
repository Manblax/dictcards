import { testToken } from "../test/auth-token";
import { expect, test } from "@playwright/test";

const api = "http://localhost:3001/auth";
const headers = { "Access-Control-Allow-Origin": "*" };
const token = "t".repeat(43);

test("requests a recovery link, preserves the return path and lets the user correct their email", async ({
  page,
}) => {
  const emails: string[] = [];
  await page.route(`${api}/forgot-password`, async (route) => {
    emails.push(route.request().postDataJSON().email);
    await route.fulfill({ status: emails.length === 1 ? 503 : 202, headers });
  });

  await page.goto("/login?redirect=/library");
  await page.getByRole("link", { name: "Забыли пароль?" }).click();
  await expect(page.getByRole("link", { name: "Вернуться ко входу" })).toHaveAttribute(
    "href",
    "/login?redirect=%2Flibrary",
  );
  const field = page.getByLabel("Эл. почта");
  const submit = page.getByRole("button", { name: "Отправить ссылку" });
  await field.fill("reader@example.com");
  await submit.click();
  await expect(page.getByText("Не удалось отправить письмо. Попробуйте позже.")).toBeVisible();
  await submit.click();
  await expect(page.getByRole("heading", { name: "Проверьте почту" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Повторить через/ })).toBeDisabled();
  await page.getByRole("button", { name: "Изменить адрес" }).click();
  await expect(field).toHaveValue("reader@example.com");
  await field.fill("updated@example.com");
  await submit.click();
  await expect(page.getByText("updated@example.com")).toBeVisible();
  expect(emails).toEqual(["reader@example.com", "reader@example.com", "updated@example.com"]);
});

test("clears the fragment, checks both passwords and returns to login with no stale session", async ({
  page,
  context,
}) => {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  const submissions: unknown[] = [];
  await page.route(`${api}/reset-password`, async (route) => {
    submissions.push(route.request().postDataJSON());
    await route.fulfill({ status: 204, headers });
  });
  const previous = testToken();
  await context.addCookies([{ name: "token", value: previous, url: "http://127.0.0.1:3000" }]);
  await page.addInitScript((previous) => {
    if (location.pathname !== "/reset-password") return;
    localStorage.setItem("token", previous);
    localStorage.setItem("user", JSON.stringify({ id: "reader", username: "reader", email: "reader@example.com" }));
  }, previous);
  await page.goto(`/reset-password#token=${token}`);
  const password = page.getByLabel("Новый пароль", { exact: true });
  const confirmation = page.getByLabel("Повторите пароль");
  const submit = page.getByRole("button", { name: "Сохранить пароль" });
  await expect(password).toBeVisible();
  await expect(page).toHaveURL("/reset-password");
  await password.fill("short");
  await confirmation.fill("short");
  await submit.click();
  await expect(page.getByText(/должен содержать/)).toBeVisible();
  await password.fill("длинный пароль");
  await page.getByRole("button", { name: "Показать пароль" }).first().click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(confirmation).toHaveAttribute("type", "password");
  await submit.click();
  await expect(page.getByText(/Пароли не совпадают/)).toBeVisible();
  expect(submissions).toEqual([]);
  await confirmation.fill("длинный пароль");
  await submit.click();
  await expect(page.getByRole("heading", { name: "Пароль изменён" })).toBeVisible();
  expect(submissions).toEqual([{ token, password: "длинный пароль" }]);
  expect(urls.some((url) => url.includes(token))).toBe(false);
  expect(await page.evaluate(() => [localStorage.getItem("user"), localStorage.getItem("token")])).toEqual([
    null,
    null,
  ]);
  expect((await context.cookies()).find((cookie) => cookie.name === "token")).toBeUndefined();
  await page.getByRole("main").getByRole("link", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Вход" })).toBeVisible();
});

test("offers another link for a missing or expired token", async ({ page }) => {
  await page.route(`${api}/reset-password`, (route) => route.fulfill({ status: 410, headers }));
  await page.goto("/reset-password");
  await expect(page.getByText("Ссылка недействительна")).toBeVisible();
  await page.goto(`/reset-password#token=${token}`);
  await page.locator("#new-password").fill("valid-password");
  await page.locator("#confirm-password").fill("valid-password");
  await page.getByRole("button", { name: "Сохранить пароль" }).click();
  await expect(page.getByText("Ссылка недействительна")).toBeVisible();
  await page.getByRole("link", { name: "Запросить новую ссылку" }).click();
  await expect(page).toHaveURL("/forgot-password");
});
