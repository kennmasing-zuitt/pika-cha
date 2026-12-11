import { describe, expect, it } from "vitest";
import { formatPrice, lineSubtotal } from "./money.js";

describe("formatPrice", () => {
    it("formats whole numbers with grouping and two decimals", () => {
        expect(formatPrice(1800)).toBe("$1,800.00");
        expect(formatPrice(38)).toBe("$38.00");
    });

    it("keeps cents", () => {
        expect(formatPrice(0.5)).toBe("$0.50");
    });
});

describe("lineSubtotal", () => {
    it("is quantity x price", () => {
        expect(lineSubtotal(2, 1800)).toBe(3600);
        expect(lineSubtotal(1, 19.99)).toBe(19.99);
    });

    it("rounds to cents", () => {
        expect(lineSubtotal(3, 0.1)).toBe(0.3);
        expect(lineSubtotal(3, 19.99)).toBe(59.97);
    });
});
