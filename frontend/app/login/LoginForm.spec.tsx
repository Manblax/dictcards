import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AuthSessionSync from "@/components/AuthSessionSync";
import UserMenu from "@/components/layout/UserMenu";
import { persistAuthSession } from "@/lib/auth";
import { testToken } from "@/test/auth-token";
import LoginForm from "./LoginForm";

const router = { replace: vi.fn(), refresh: vi.fn() };
const params = new URLSearchParams("error=session_expired&redirect=/library");
const user = { id: "reader", username: "reader", email: "reader@example.com" };

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => params,
}));

function openLogin() {
  render(
    <>
      <AuthSessionSync />
      <UserMenu />
      <LoginForm showGoogleAuth={false} socialAuthEnabled={false} />
    </>,
  );
}

describe("sign-in after the server rejects the session cookie", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("clears the rejected session and lets the user sign in again without a logout", async () => {
    const keyboard = userEvent.setup();
    const token = testToken(3600, "new");
    persistAuthSession(testToken(3600, "old"), user);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ access_token: token, user })));

    openLogin();
    await waitFor(() => expect(localStorage.getItem("token")).toBeNull());
    expect(document.cookie).not.toContain("token=");
    expect(screen.queryByRole("button", { name: "Меню пользователя" })).not.toBeInTheDocument();
    expect(screen.getByText("Сеанс завершён. Войдите снова.")).toBeVisible();
    expect(router.replace).not.toHaveBeenCalled();

    await keyboard.type(screen.getByLabelText("Эл. почта или имя пользователя"), "reader");
    await keyboard.type(screen.getByLabelText("Пароль", { exact: true }), "test-password");
    await keyboard.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/library"));
    expect(localStorage.getItem("token")).toBe(token);
    expect(document.cookie).toContain(token);
    expect(screen.getByRole("button", { name: "Меню пользователя" })).toBeVisible();
  });

  it("keeps a valid replacement session and returns to the requested page", async () => {
    const token = testToken();
    persistAuthSession(token, user);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([])));
    openLogin();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/library"));
    expect(localStorage.getItem("token")).toBe(token);
    expect(document.cookie).toContain(token);
  });
});
