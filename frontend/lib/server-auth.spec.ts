import { beforeEach, describe, expect, it, vi } from "vitest";
import { testToken } from "../test/auth-token";

const cookiesMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

describe("getServerAuthToken", () => {
  beforeEach(() => {
    cookiesMock.mockReset();
  });

  it("returns the token cookie value", async () => {
    const token = testToken();
    cookiesMock.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: token }),
    });
    const { getServerAuthToken } = await import("./server-auth");

    await expect(getServerAuthToken()).resolves.toBe(token);
  });

  it.each([testToken(-10), "invalid"])("ignores an unusable cookie %s", async (value) => {
    cookiesMock.mockResolvedValue({ get: () => ({ value }) });
    const { getServerAuthToken } = await import("./server-auth");
    await expect(getServerAuthToken()).resolves.toBeNull();
  });

  it("returns null when the token cookie is missing", async () => {
    cookiesMock.mockResolvedValue({
      get: vi.fn().mockReturnValue(undefined),
    });
    const { getServerAuthToken } = await import("./server-auth");

    await expect(getServerAuthToken()).resolves.toBeNull();
  });
});
