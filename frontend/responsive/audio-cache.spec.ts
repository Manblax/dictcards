import { expect, test } from "@playwright/test";

// A short, valid silent PCM recording exercises real Blob URL playback.
function recording() {
  const wav = Buffer.alloc(44 + 1600);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(1600, 40);
  return wav;
}

test.beforeEach(async ({ page }) => {
  await page.context().addCookies([{ name: "token", value: "responsive-test", url: "http://127.0.0.1:3100" }]);
  await page.addInitScript(() => {
    localStorage.setItem("token", "responsive-test");
    if (!localStorage.getItem("user")) {
      localStorage.setItem("user", JSON.stringify({ id: "test", username: "tester", email: "test@example.com" }));
    }
    localStorage.setItem("preferred-pronunciation-variant", "uk");
  });
});

test("isolates accounts and stops reusing IPA at the server deadline", async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(new Date(start));
  let lookups = 0;
  await page.route("**/dictionary/lookup?**", route => {
    const word = new URL(route.request().url()).searchParams.get("word");
    if (word === "carry on") lookups++;
    return route.fulfill({ json: {
      word, normalizedWord: word, definitions: [], ipa: { uk: `/entry-${lookups}/` },
      audio: {}, cached: true, expiresAt: new Date(start + 60000).toISOString(),
    } });
  });
  const row = page.locator(".module-term-body").first();
  async function visit(expected: number) {
    await page.goto("/module/responsive");
    await row.scrollIntoViewIfNeeded();
    await expect(row.getByLabel("UK транскрипция", { exact: true })).toHaveText(`/entry-${expected}/`);
    expect(lookups).toBe(expected);
  }
  await visit(1);
  await visit(1);
  await page.evaluate(() => localStorage.setItem("user", JSON.stringify({ id: "other", username: "other" })));
  await visit(2);
  await page.clock.setFixedTime(new Date(start + 59000));
  await visit(2);
  await page.clock.setFixedTime(new Date(start + 60000));
  await visit(3);
});

test("keeps accent labels and transcriptions in place while audio loads", async ({ page }) => {
  await page.route("**/dictionary/lookup?**", route => {
    const word = new URL(route.request().url()).searchParams.get("word");
    const ipa = word === "carry on" ? { uk: "/ˌkæri ˈɒn/", us: "/ˌkæri ˈɑːn/" } : {};
    const path = `/dictionary/audio/${word?.replaceAll(" ", "-")}`;
    return route.fulfill({ json: {
      word, normalizedWord: word, definitions: [], ipa,
      audio: { uk: `${path}-uk`, us: `${path}-us` }, cached: true,
    } });
  });
  await page.goto("/module/responsive");

  for (const word of ["carry on", "look up"]) {
    const group = page.getByRole("group", { name: `Произношение: ${word}`, exact: true });
    await group.scrollIntoViewIfNeeded();
    const labels = group.getByText(/^(UK|US|\/.+\/)$/);
    await expect(labels).toHaveText(word === "carry on" ? ["UK", "/ˌkæri ˈɒn/", "US", "/ˌkæri ˈɑːn/"] : ["UK", "US"]);
    const positions = () => labels.evaluateAll(elements => elements.map(element => {
      const { x, y } = element.getBoundingClientRect();
      return { text: element.textContent, x, y: y + window.scrollY };
    }));

    for (const accent of ["UK", "US"]) {
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      await page.route("**/dictionary/audio/**", async route => {
        await pending;
        await route.fulfill({ contentType: "audio/wav", body: recording() });
      }, { times: 1 });

      const button = group.getByRole("button", { name: `Воспроизвести ${accent} произношение: ${word}` });
      const before = await positions();
      await button.click();
      await expect(button.locator(".loading-spinner")).toBeVisible();
      const during = await positions();
      release();
      await expect(button).toBeEnabled();
      expect(during).toEqual(before);
      expect(await positions()).toEqual(before);
    }
  }
});

test("reuses audio within the tab and pronunciation metadata even after reload", async ({ page }) => {
  let lookups = 0;
  let downloads = 0;
  let speech = 0;
  await page.route("**/dictionary/lookup?**", route => {
    const word = new URL(route.request().url()).searchParams.get("word");
    if (word === "carry on") lookups++;
    return route.fulfill({ json: {
      word, normalizedWord: word, definitions: [], ipa: { uk: "/ˌkæri ˈɒn/" }, expiresAt: null,
      audio: { uk: "/dictionary/audio/carry-on-uk", us: "/dictionary/audio/carry-on-us" }, cached: true,
    } });
  });
  await page.route("**/dictionary/audio/**", route => {
    downloads++;
    return route.fulfill({ contentType: "audio/wav", body: recording() });
  });
  await page.route("**/tts", route => {
    speech++;
    return route.fulfill({ contentType: "audio/wav", body: recording() });
  });

  await page.goto("/module/responsive");
  const row = page.locator(".module-term-body").first();
  await row.scrollIntoViewIfNeeded();
  await expect(row.getByLabel("UK транскрипция", { exact: true })).toBeVisible();
  expect(lookups).toBe(1);
  expect(downloads).toBe(0);
  const uk = row.getByRole("button", { name: "Воспроизвести UK произношение: carry on", exact: true });
  await uk.click();
  await expect.poll(() => downloads).toBe(1);
  await expect(uk).toBeEnabled();
  await uk.click();
  await expect(uk).toBeEnabled();
  expect(downloads).toBe(1);

  await page.locator(".study-modes").getByRole("link", { name: "card", exact: true }).click();
  const cardAudio = page.getByRole("button", { name: "Воспроизвести произношение", exact: true });
  await cardAudio.click();
  await expect(cardAudio).toBeEnabled();
  expect(downloads).toBe(1);
  expect(lookups).toBe(1);
  expect(speech).toBe(0);

  await page.getByRole("link", { name: "Назад к модулю", exact: true }).click();
  await uk.click();
  await expect(uk).toBeEnabled();
  expect(downloads).toBe(1);
  expect(lookups).toBe(1);
  await row.getByRole("button", { name: "Воспроизвести US произношение: carry on", exact: true }).click();
  await expect.poll(() => downloads).toBe(2);

  await page.reload();
  await row.scrollIntoViewIfNeeded();
  await expect(row.getByLabel("UK транскрипция", { exact: true })).toHaveText("/ˌkæri ˈɒn/");
  expect(downloads).toBe(2);
  await uk.click();
  // Playwright routing disables the browser HTTP cache, unlike a normal visit.
  await expect.poll(() => downloads).toBe(3);
  await expect(uk).toBeEnabled();
  expect(lookups).toBe(1);
  expect(speech).toBe(0);
});

test("separates sources, refreshes a removed recording once and clears saved lookups on logout", async ({ page }) => {
  const lookups: string[] = [];
  const downloads: string[] = [];
  let clip = "old";
  await page.route("**/dictionary/lookup?**", route => {
    const params = new URL(route.request().url()).searchParams;
    const source = params.get("source")!;
    const word = params.get("word");
    if (word === "carry on") lookups.push(source);
    return route.fulfill({ json: {
      word, normalizedWord: word, definitions: [], ipa: { uk: `/${source}/` },
      audio: { uk: `/dictionary/audio/${clip}` }, cached: true,
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    } });
  });
  await page.route("**/dictionary/audio/**", route => {
    const id = route.request().url().split("/").pop()!;
    downloads.push(id);
    return id === "old"
      ? route.fulfill({ status: 404 })
      : route.fulfill({ contentType: "audio/wav", body: recording() });
  });
  const row = page.locator(".module-term-body").first();
  const uk = row.getByRole("button", { name: "Воспроизвести UK произношение: carry on" });
  async function visit(source: string) {
    await page.evaluate(value => localStorage.setItem("preferred-dictionary-source", value), source);
    await page.goto("/module/responsive");
    await row.scrollIntoViewIfNeeded();
    await expect(row.getByLabel("UK транскрипция", { exact: true })).toHaveText(`/${source}/`);
  }
  await page.goto("/module/responsive");
  await row.scrollIntoViewIfNeeded();
  await expect(row.getByLabel("UK транскрипция", { exact: true })).toHaveText("/cambridge/");
  await visit("oxford");
  await visit("cambridge");
  expect(lookups).toEqual(["cambridge", "oxford"]);
  expect(downloads).toHaveLength(0);

  clip = "new";
  await uk.click();
  await expect(uk).toBeEnabled();
  expect(downloads).toEqual(["old", "new"]);
  await visit("cambridge");
  await uk.click();
  await expect(uk).toBeEnabled();
  expect(downloads).toEqual(["old", "new", "new"]);
  expect(lookups).toEqual(["cambridge", "oxford", "cambridge"]);

  await page.getByRole("button", { name: "Меню пользователя" }).click();
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.context().addCookies([{ name: "token", value: "responsive-test", url: "http://127.0.0.1:3100" }]);
  await visit("oxford");
  await visit("cambridge");
  expect(lookups.slice(3)).toEqual(["oxford", "cambridge"]);
});
