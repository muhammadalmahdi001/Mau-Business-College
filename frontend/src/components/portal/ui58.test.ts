// A58 — the pure helpers behind the batch 58 screens: clock hours, password rules, readable lists.
import { describe, expect, it } from "vitest";
import {
  andList,
  classesIn,
  hourText,
  hoursBetween,
  listText,
  localHourNow,
  passwordProblems,
  shortId,
  type PasswordRules,
} from "./ui58";

const rules: PasswordRules = { minLength: 10, minClasses: 3, maxAgeDays: 0, blockReuse: 1 };

describe("hourText", () => {
  it("pads to two digits", () => {
    expect(hourText(7)).toBe("07:00");
    expect(hourText(21)).toBe("21:00");
  });
  it("wraps negative and large hours onto the clock", () => {
    expect(hourText(24)).toBe("00:00");
    expect(hourText(-1)).toBe("23:00");
    expect(hourText(49)).toBe("01:00");
  });
});

describe("hoursBetween", () => {
  it("counts a window that crosses midnight", () => {
    expect(hoursBetween(21, 7)).toBe(10);
    expect(hoursBetween(22, 6)).toBe(8);
  });
  it("counts a window inside one day", () => {
    expect(hoursBetween(9, 17)).toBe(8);
  });
  it("treats equal start and end as no window", () => {
    expect(hoursBetween(8, 8)).toBe(0);
  });
});

describe("localHourNow", () => {
  it("applies the minutes offset to a fixed moment, whatever the machine's own time zone", () => {
    const utcNoon = Date.UTC(2026, 10, 20, 12, 0, 0);
    expect(localHourNow(180, utcNoon)).toBe(15);
    expect(localHourNow(0, utcNoon)).toBe(12);
    expect(localHourNow(-300, utcNoon)).toBe(7);
  });
  it("rolls over midnight", () => {
    const utc2230 = Date.UTC(2026, 10, 20, 22, 30, 0);
    expect(localHourNow(180, utc2230)).toBe(1);
  });
});

describe("classesIn", () => {
  it("counts the kinds of character used", () => {
    expect(classesIn("abc")).toBe(1);
    expect(classesIn("abcDEF")).toBe(2);
    expect(classesIn("abcDEF123")).toBe(3);
    expect(classesIn("abcDEF123!")).toBe(4);
    expect(classesIn("")).toBe(0);
  });
});

describe("passwordProblems", () => {
  it("accepts a password that meets both rules", () => {
    expect(passwordProblems("Mango7Lantern", rules)).toEqual([]);
  });
  it("names the length problem with how far off it is", () => {
    const p = passwordProblems("Ab1!", rules);
    expect(p.some((x) => x.includes("10 characters") && x.includes("now 4"))).toBe(true);
  });
  it("names the character-kind problem", () => {
    const p = passwordProblems("alllowercaseletters", rules);
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("3 of");
    expect(p[0]).toContain("now 1");
  });
  it("reports both problems together", () => {
    expect(passwordProblems("abc", rules)).toHaveLength(2);
  });
  it("follows a stricter policy", () => {
    expect(passwordProblems("Mango7Lantern", { ...rules, minLength: 16 })).toHaveLength(1);
    expect(passwordProblems("Mango7Lantern!", { ...rules, minClasses: 4, minLength: 12 })).toEqual(
      [],
    );
  });
});

describe("andList", () => {
  it("reads naturally for any length", () => {
    expect(andList([])).toBe("");
    expect(andList(["grades"])).toBe("grades");
    expect(andList(["grades", "fees"])).toBe("grades and fees");
    expect(andList(["profile", "grades", "attendance"])).toBe("profile, grades and attendance");
  });
});

describe("listText", () => {
  it("joins arrays and drops empties", () => {
    expect(listText(["a", "", "b"])).toBe("a, b");
    expect(listText(["a", "b"], " / ")).toBe("a / b");
  });
  it("passes plain values through as text", () => {
    expect(listText("hello")).toBe("hello");
    expect(listText(undefined)).toBe("");
  });
});

describe("shortId", () => {
  it("shortens long ids and leaves short ones", () => {
    expect(shortId("abcdefghijklmnop").length).toBeLessThanOrEqual(11);
    expect(shortId("abc")).toBe("abc");
  });
});
