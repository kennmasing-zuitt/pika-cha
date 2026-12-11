import { describe, expect, it } from "vitest";
import { formatPrice } from "./money.js";

describe("formatPrice", () => {
    it("formats whole numbers with grouping and two decimals", () => {
        expect(formatPrice(1800)).toBe("$1,800.00");
        expect(formatPrice(38)).toBe("$38.00");
    });

    it("keeps cents", () => {
        expect(formatPrice(0.5)).toBe("$0.50");
    });
});
