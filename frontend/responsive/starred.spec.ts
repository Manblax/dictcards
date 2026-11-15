import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const modes = ["card", "learn", "test", "write", "spell"] as const;

function moduleId(page: Page) {
  return new URL(page.url()).pathname.split("/")[2];
}

function tab(page: Page, starred: boolean) {
  return page.getByRole("tab", { name: starred ? /^Избранные \(/ : /^Все \(/ });
}

function star(page: Page, term: string, selected = false) {
  return page.getByRole("button", {
    name: `${selected ? "Убрать из избранного" : "Добавить в избранное"}: ${term}`,
    exact: true,
  });
}

async function saveFavorite(page: Page, action: () => Promise<void>) {
  const pathname = new URL(page.url()).pathname;
  const response = page.waitForResponse(response =>
    response.request().method() === "PATCH" && response.url().endsWith("/favorite"));
  const refresh = page.waitForResponse(response =>
    new URL(response.url()).pathname === pathname && response.request().headers().rsc === "1");
  await action();
  expect((await response).ok()).toBe(true);
  // Refresh streams can stay open in Next's development server. Wait for its
  // headers, then use app links for subsequent navigation so the router can
  // coordinate cancellation rather than racing a hard page.goto.
  expect((await refresh).ok()).toBe(true);
}

async function toggleStar(page: Page, term: string, selected = false) {
  await saveFavorite(page, () => star(page, term, selected).click());
}

async function storedTermIds(page: Page, key: string) {
  return page.evaluate(key => {
    const value = sessionStorage.getItem(key);
    return value ? JSON.parse(JSON.parse(value).fingerprint).map((term: { id: string }) => term.id) : null;
  }, key);
}

test.beforeEach(async ({ page }) => {
  await page.context().addCookies([{ name: "token", value: "responsive-test", url: "http://127.0.0.1:3100" }]);
  await page.addInitScript(() => {
    localStorage.setItem("token", "responsive-test");
    localStorage.setItem("user", JSON.stringify({ id: "test", username: "responsive_tester", email: "responsive@example.com" }));
  });
  await page.goto(`/module/inline-${randomUUID()}`);
});

test("individual stars persist, filter counts update, and the empty selection cannot start practice", async ({ page }, info) => {
  await expect(tab(page, false)).toHaveText("Все (12)");
  await expect(tab(page, true)).toHaveText("Избранные (0)");
  await star(page, "carry on").focus();
  await saveFavorite(page, () => page.keyboard.press("Enter"));
  await expect(star(page, "carry on", true)).toHaveAttribute("aria-pressed", "true");
  await toggleStar(page, "look up");
  await expect(tab(page, true)).toHaveText("Избранные (2)");
  await tab(page, true).click();
  await expect(page).toHaveURL(/\?starred=1$/);
  await expect(page.locator(".module-term-body")).toHaveCount(2);
  for (const mode of modes) {
    await expect(page.locator(".study-modes").getByRole("link", { name: mode, exact: true }))
      .toHaveAttribute("href", `/module/${moduleId(page)}/${mode}?starred=1`);
  }
  await page.screenshot({ path: info.outputPath("starred.png") });
  await page.reload();
  await expect(tab(page, true)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".module-term-body")).toHaveCount(2);
  await toggleStar(page, "carry on", true);
  await expect(page.locator(".module-term-body")).toHaveCount(1);
  await toggleStar(page, "look up", true);
  await expect(page.locator(".module-term-body")).toHaveCount(0);
  await expect(tab(page, true)).toHaveText("Избранные (0)");
  await expect(page.locator(".study-modes a[href]:not([aria-disabled='true'])")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: info.outputPath("empty-starred.png") });
  await tab(page, false).click();
  await expect(page.locator(".module-term-body")).toHaveCount(12);
  await expect(page).not.toHaveURL(/starred=1/);
  await expect(page.locator(".study-modes").getByRole("link", { name: "card", exact: true }))
    .toHaveAttribute("href", `/module/${moduleId(page)}/card`);
});

test("failed star writes roll back and can be retried", async ({ page }) => {
  await page.route("**/terms/*/favorite", route => route.fulfill({ status: 500, json: { message: "Temporary failure" } }), { times: 1 });
  await star(page, "carry on").click();
  await expect(star(page, "carry on")).toBeEnabled();
  await expect(star(page, "carry on")).toHaveAttribute("aria-pressed", "false");
  await expect(tab(page, true)).toHaveText("Избранные (0)");
  await expect(page.locator('[role="alert"]').filter({ hasText: /\S/ })).toHaveCount(1);
  await toggleStar(page, "carry on");
  await expect(tab(page, true)).toHaveText("Избранные (1)");
  await page.reload();
  await expect(star(page, "carry on", true)).toHaveAttribute("aria-pressed", "true");
});

test("a star failure after switching filters remains visible and can be retried", async ({ page }) => {
  let failRequest!: () => void;
  let requestStarted!: () => void;
  const failure = new Promise<void>(resolve => { failRequest = resolve; });
  const started = new Promise<void>(resolve => { requestStarted = resolve; });
  await page.route("**/terms/*/favorite", async route => {
    requestStarted();
    await failure;
    await route.fulfill({ status: 500, json: { message: "Temporary failure" } });
  }, { times: 1 });

  await star(page, "carry on").click();
  await started;
  await tab(page, true).click();
  await expect(page.locator(".module-term-body")).toHaveCount(1);
  await expect(page.locator(".study-modes a[href]:not([aria-disabled='true'])")).toHaveCount(0);
  const failedResponse = page.waitForResponse(response => response.url().endsWith("/favorite") && response.status() === 500);
  failRequest();
  await failedResponse;

  await expect(page.locator(".module-term-body")).toHaveCount(0);
  await expect(tab(page, true)).toHaveText("Избранные (0)");
  const error = page.getByRole("alert").filter({ hasText: "Не удалось добавить «carry on» в избранное" });
  await expect(error).toBeVisible();
  const retry = page.getByRole("button", { name: "Повторить добавление в избранное: carry on", exact: true });
  await expect(retry).toBeVisible();
  await saveFavorite(page, () => retry.click());
  await expect(error).toHaveCount(0);
  await expect(page.locator(".module-term-body")).toHaveCount(1);
  await expect(star(page, "carry on", true)).toHaveAttribute("aria-pressed", "true");
  await expect(tab(page, true)).toHaveText("Избранные (1)");
});

test("star changes and tab switches preserve the active text draft", async ({ page }) => {
  await page.getByRole("button", { name: "Редактировать карточку 1", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Термин 1", exact: true });
  await field.fill("draft survives stars");
  await toggleStar(page, "carry on");
  await expect(field).toHaveValue("draft survives stars");
  await tab(page, true).click();
  await expect(field).toHaveValue("draft survives stars");
  await toggleStar(page, "carry on", true);
  await expect(tab(page, true)).toHaveText("Избранные (0)");
  await expect(page.getByText("Редактирование — карточка не в избранном", { exact: true })).toBeVisible();
  await expect(field).toHaveValue("draft survives stars");
  await expect(page.locator(".module-term-body")).toHaveCount(1);
  await toggleStar(page, "carry on");
  await tab(page, false).click();
  await expect(field).toHaveValue("draft survives stars");
  await page.getByRole("button", { name: "Сохранить карточку 1", exact: true }).click();
  await expect(star(page, "draft survives stars", true)).toBeVisible();
  await page.reload();
  await expect(star(page, "draft survives stars", true)).toHaveAttribute("aria-pressed", "true");
  await expect(tab(page, true)).toHaveText("Избранные (1)");
});

test("full-module editing preserves favorites and stable ids while adding a new card", async ({ page }) => {
  await toggleStar(page, "carry on");
  const id = moduleId(page);
  await page.getByRole("button", { name: "Действия с модулем", exact: true }).click();
  await page.getByRole("menuitem", { name: "Редактировать", exact: true }).click();
  await expect(page).toHaveURL(`/module/${id}/edit`);
  await page.getByRole("textbox", { name: "Термин 1", exact: true }).fill("still a favorite");
  await page.getByRole("button", { name: "+ Добавить карточку", exact: true }).click();
  await page.getByRole("textbox", { name: "Термин 13", exact: true }).fill("new card");
  await page.getByRole("textbox", { name: "Определение 13", exact: true }).fill("new definition");
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(page).toHaveURL(`/module/${id}`);
  await expect(star(page, "still a favorite", true)).toHaveAttribute("aria-pressed", "true");
  await expect(tab(page, true)).toHaveText("Избранные (1)");
  await expect(tab(page, false)).toHaveText("Все (13)");
  const saved = await (await page.request.get(`http://127.0.0.1:3101/dictcards/${id}`)).json();
  expect(saved.terms[0]).toMatchObject({ id: "term-0", term: "still a favorite", isFavorite: true });
  expect(saved.terms[12]).toMatchObject({ term: "new card", isFavorite: false });
  await page.reload();
  await expect(star(page, "still a favorite", true)).toBeVisible();
});

for (const selectedCount of [1, 2]) {
  test(`all five modes study only ${selectedCount} starred cards without overwriting all-card progress`, async ({ page }) => {
    await toggleStar(page, "carry on");
    if (selectedCount === 2) await toggleStar(page, "look up");
    const id = moduleId(page);
    const selectedIds = Array.from({ length: selectedCount }, (_, index) => `term-${index}`);
    const allIds = Array.from({ length: 12 }, (_, index) => `term-${index}`);
    for (const mode of modes) {
      if (mode === "card") {
        await page.locator(".study-modes").getByRole("link", { name: mode, exact: true }).click();
        await expect(page).toHaveURL(`/module/${id}/${mode}`);
      } else {
        await page.goto(`/module/${id}/${mode}`);
      }
      if (mode === "test") {
        await expect(page.getByLabel("Вопросы (максимум 12)")).toBeVisible();
        await page.getByRole("button", { name: "Начать test", exact: true }).click();
      }
      const allKey = `dictcards:${mode}:${id}`;
      const starredKey = `${allKey}:starred`;
      await expect.poll(() => storedTermIds(page, allKey)).toEqual(allIds);
      const previousAllState = await page.evaluate(key => sessionStorage.getItem(key), allKey);
      await page.goto(`/module/${id}/${mode}?starred=1`);
      await expect(page.getByText(/Только избранные/)).toBeVisible();
      if (mode === "test") {
        await expect(page.getByLabel(`Вопросы (максимум ${selectedCount})`)).toBeVisible();
        await page.getByRole("button", { name: "Начать test", exact: true }).click();
      }
      await expect.poll(() => storedTermIds(page, starredKey)).toEqual(selectedIds);
      expect(await page.evaluate(key => sessionStorage.getItem(key), allKey)).toBe(previousAllState);
      await expect(page.locator(`a[href="/module/${id}?starred=1"]`).first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  });
}

test("direct starred study URLs with no stars show an empty state instead of all terms", async ({ page }) => {
  const id = moduleId(page);
  for (const mode of modes) {
    await page.goto(`/module/${id}/${mode}?starred=1`);
    await expect(page.getByRole("heading", { name: "Нет избранных терминов", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Выбрать термины", exact: true })).toHaveAttribute("href", `/module/${id}`);
    expect(await storedTermIds(page, `dictcards:${mode}:${id}:starred`)).toBeNull();
  }
});
