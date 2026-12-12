import type { Page } from "@playwright/test";
import { testToken } from "../test/auth-token";

export async function signIn(page: Page, token = testToken()) {
  await page.context().addCookies([{ name: "token", value: token, url: "http://127.0.0.1:3100" }]);
  await page.addInitScript((token) => {
    localStorage.setItem("token", token);
    if (!localStorage.getItem("user")) {
      localStorage.setItem("user", JSON.stringify({ id: "test", username: "responsive_tester", email: "responsive@example.com" }));
    }
  }, token);
}
