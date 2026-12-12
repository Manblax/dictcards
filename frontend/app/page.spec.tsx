import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { testToken } from "@/test/auth-token";
import Home from "./page";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => { throw new Error("redirect"); }),
}));

function session(token = testToken()) {
  vi.mocked(cookies).mockResolvedValue({
    get: () => ({ name: "token", value: token }),
  } as Awaited<ReturnType<typeof cookies>>);
}

describe("recent modules", () => {
  it("renders the guest page for an expired cookie without fetching modules", async () => {
    session(testToken(-1));
    vi.stubGlobal("fetch", vi.fn());
    render(await Home());
    expect(screen.getByText("Учите слова по своим модулям")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([401, 403])("sends a rejected session (%i) to sign-in", async (status) => {
    session();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
    await expect(Home()).rejects.toThrow("redirect");
    expect(redirect).toHaveBeenCalledWith("/login?error=session_expired&redirect=%2F");
  });

  it("shows a loading error when the API fails", async () => {
    session();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
    render(await Home());
    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось загрузить модули");
    expect(screen.queryByText(/Нет недавних модулей/)).not.toBeInTheDocument();
  });

  it("shows the empty state only on a successful empty response", async () => {
    session();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([])));
    render(await Home());
    expect(screen.getByText(/Нет недавних модулей/)).toBeInTheDocument();
  });
});
