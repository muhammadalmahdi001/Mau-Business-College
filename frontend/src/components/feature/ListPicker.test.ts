import { describe, expect, it } from "vitest";
import { listKind } from "./ListPicker";

describe("listKind", () => {
  it("maps file lists to uploads", () => {
    for (const n of ["assetIds", "fileAssetIds", "evidenceIds", "mediaAssetIds"])
      expect(listKind(n)).toBe("files");
  });
  it("maps id lists to pickers", () => {
    expect(listKind("lessonIds")).toBe("lesson");
    expect(listKind("questionIds")).toBe("question");
    expect(listKind("userIds")).toBe("user");
    expect(listKind("courseIds")).toBe("course");
  });
  it("leaves other lists plain", () => {
    expect(listKind("tags")).toBeNull();
    expect(listKind("assetIdsX")).toBeNull();
  });
});
