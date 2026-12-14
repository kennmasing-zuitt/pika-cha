import { describe, expect, it } from "vitest";
import { formatOrderDate } from "./date.js";

describe("formatOrderDate", () => {
    it("writes day, short month and year", () => {
        expect(formatOrderDate("2026-12-14T08:00:00.000Z")).toBe("14 Dec 2026");
        expect(formatOrderDate("2026-12-03T23:59:59.000Z")).toBe("3 Dec 2026");
    });

    it("uses the UTC day, whatever the machine's zone", () => {
        expect(formatOrderDate("2026-12-31T23:30:00.000Z")).toBe("31 Dec 2026");
        expect(formatOrderDate("2027-01-01T00:30:00.000Z")).toBe("1 Jan 2027");
    });

    it("keeps September at three letters", () => {
        expect(formatOrderDate("2026-09-09T10:00:00.000Z")).toBe("9 Sep 2026");
    });

    it("returns an empty string for a missing or bad date", () => {
        expect(formatOrderDate(undefined)).toBe("");
        expect(formatOrderDate("nope")).toBe("");
    });
});
