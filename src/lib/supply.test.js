import { describe, expect, it } from "vitest";
import {
    BLOCKED_COPY,
    LIMIT_COPY,
    LOAD_FAILED_COPY,
    MAX_PER_PRODUCT,
    unavailableTag,
} from "./supply.js";

describe("unavailableTag", () => {
    it.each([
        ["out_of_stock", "Out of stock"],
        ["discontinued", "Discontinued"],
        [null, "Not for sale right now"],
        [undefined, "Not for sale right now"],
        ["something_else", "Not for sale right now"],
    ])("inactive product with reason %s reads %s", (unavailableReason, text) => {
        expect(unavailableTag({ isActive: false, unavailableReason })).toBe(text);
    });

    it("is empty for an active product, even with a stale reason", () => {
        expect(unavailableTag({ isActive: true, unavailableReason: null })).toBe("");
        expect(unavailableTag({ isActive: true, unavailableReason: "discontinued" })).toBe("");
    });

    it("is empty while the product is loading (undefined) or failed (null)", () => {
        expect(unavailableTag(undefined)).toBe("");
        expect(unavailableTag(null)).toBe("");
    });
});

describe("supply copy", () => {
    it("matches the approved lines and the cap", () => {
        expect(MAX_PER_PRODUCT).toBe(5);
        expect(LIMIT_COPY).toBe("Limited supply: max 5");
        expect(BLOCKED_COPY).toBe("Remove unavailable items to check out.");
        expect(LOAD_FAILED_COPY).toBe("Couldn't load this item");
    });
});
