import { beforeEach, describe, expect, it, vi } from "vitest";
import { getModule } from "@/lib/api";
import { getServerAuthToken } from "@/lib/server-auth";
import { redirect } from "next/navigation";
import CardPage from "./card/page";
import LearnPage from "./learn/page";
import TestPage from "./test/page";
import WritePage from "./write/page";
import SpellPage from "./spell/page";
import ModulePage from "./page";

vi.mock("@/lib/api", () => ({ getModule: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({ getServerAuthToken: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => { throw new Error("redirect"); }),
  notFound: vi.fn(() => { throw new Error("notFound"); }),
}));

const terms = [
  { id: "a", term: "apple", definition: "a fruit", isFavorite: true },
  { id: "b", term: "book", definition: "pages", isFavorite: false },
];

describe.each([
  ["card", CardPage], ["learn", LearnPage], ["test", TestPage], ["write", WritePage], ["spell", SpellPage],
] as const)("%s study route", (mode, Page) => {
  beforeEach(() => {
    vi.mocked(getServerAuthToken).mockResolvedValue("token");
    vi.mocked(getModule).mockResolvedValue({
      id: "module-1", title: "Words", termCount: 2, author: "user", terms,
      createdAt: new Date(), updatedAt: new Date(),
    });
  });

  it("passes only starred terms into the exercise", async () => {
    const result = await Page({ params: Promise.resolve({ id: "module-1" }), searchParams: Promise.resolve({ starred: "1" }) });
    expect(result.props).toMatchObject({ moduleId: "module-1", starredOnly: true, terms: [terms[0]] });
  });

  it("retains the ordinary full module when no starred scope is requested", async () => {
    const result = await Page({ params: Promise.resolve({ id: "module-1" }), searchParams: Promise.resolve({}) });
    expect(result.props).toMatchObject({ starredOnly: false, terms });
  });

  it("retains starred scope when redirecting through authentication", async () => {
    vi.mocked(getServerAuthToken).mockResolvedValue(null);
    await expect(Page({ params: Promise.resolve({ id: "module-1" }), searchParams: Promise.resolve({ starred: "1" }) })).rejects.toThrow("redirect");
    expect(redirect).toHaveBeenCalledWith(`/login?redirect=${encodeURIComponent(`/module/module-1/${mode}?starred=1`)}`);
  });
});

it("preserves the starred module filter through login", async () => {
  vi.mocked(getServerAuthToken).mockResolvedValue(null);
  await expect(ModulePage({ params: Promise.resolve({ id: "module-1" }), searchParams: Promise.resolve({ starred: "1" }) })).rejects.toThrow("redirect");
  expect(redirect).toHaveBeenCalledWith(`/login?redirect=${encodeURIComponent("/module/module-1?starred=1")}`);
});
