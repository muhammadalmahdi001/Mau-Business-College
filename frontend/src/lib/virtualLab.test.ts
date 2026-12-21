import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({ apiFetch: vi.fn() }));
import { apiFetch } from "./api";
import { labsLaunchUrl, launchVirtualLab } from "./virtualLab";

describe("virtual labs launch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("puts the assertion in the fragment of the labs home, never in the query string", () => {
    const u = labsLaunchUrl("https://labs.example.org/", "abc.def+/=");
    expect(u).toBe("https://labs.example.org/platform/#assertion=abc.def%2B%2F%3D");
    expect(new URL(u).search).toBe("");
  });

  it("encodes a selected VTL destination into the fragment", () => {
    const u = labsLaunchUrl("https://labs.example.org", "a.b", "lab:IPLAB");
    expect(u).toBe("https://labs.example.org/platform/#assertion=a.b&target=lab%3AIPLAB");
    expect(new URL(u).search).toBe("");
  });

  it("opens the labs in a new tab without an opener", async () => {
    (apiFetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      assertion: "a.b",
      labUrl: "https://labs.example.org",
    });
    const popup = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
    const open = vi.fn(() => popup);
    vi.stubGlobal("window", { open });
    expect(await launchVirtualLab()).toBeNull();
    expect(open).toHaveBeenCalledWith("about:blank", "_blank");
    expect(popup.opener).toBeNull();
    expect(popup.location.replace).toHaveBeenCalledWith(
      "https://labs.example.org/platform/#assertion=a.b",
    );
  });

  it("reports a blocked popup before requesting an assertion", async () => {
    vi.stubGlobal("window", { open: vi.fn(() => null) });
    expect(await launchVirtualLab("terminal")).toMatch(/Allow pop-ups/);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("explains when the labs address is not configured", async () => {
    (apiFetch as ReturnType<typeof vi.fn>).mockResolvedValue({ assertion: "a.b", labUrl: null });
    const popup = { opener: null, location: { replace: vi.fn() }, close: vi.fn() };
    vi.stubGlobal("window", { open: vi.fn(() => popup) });
    expect(await launchVirtualLab()).toMatch(/not configured/);
    expect(popup.close).toHaveBeenCalledOnce();
  });
});
