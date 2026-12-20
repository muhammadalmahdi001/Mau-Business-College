import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("./api", () => ({ apiFetch: vi.fn() }));
import { apiFetch } from "./api";
import { labsLaunchUrl, launchVirtualLab } from "./virtualLab";

describe("virtual labs launch", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("puts the assertion in the fragment of the labs home, never in the query string", () => {
    const u = labsLaunchUrl("https://labs.example.org/", "abc.def+/=");
    expect(u).toBe("https://labs.example.org/platform/#assertion=abc.def%2B%2F%3D");
    expect(new URL(u).search).toBe("");
  });

  it("opens the labs in a new tab without an opener", async () => {
    (apiFetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      assertion: "a.b",
      labUrl: "https://labs.example.org",
    });
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    expect(await launchVirtualLab()).toBeNull();
    expect(open).toHaveBeenCalledWith(
      "https://labs.example.org/platform/#assertion=a.b",
      "_blank",
      "noopener",
    );
  });

  it("explains when the labs address is not configured", async () => {
    (apiFetch as ReturnType<typeof vi.fn>).mockResolvedValue({ assertion: "a.b", labUrl: null });
    expect(await launchVirtualLab()).toMatch(/not configured/);
  });
});
