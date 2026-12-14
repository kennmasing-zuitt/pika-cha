import { describe, expect, it } from "vitest";
import { PRODUCT_MESSAGES, toPayload, validateProduct } from "./validation.js";

const ok = { name: "Gyokuro 40g", description: "Shaded for three weeks.", price: "24" };

describe("validateProduct", () => {
    it("accepts a complete product", () => {
        expect(validateProduct(ok)).toEqual({});
    });

    it.each(["", "   "])("rejects the name %j", (name) => {
        expect(validateProduct({ ...ok, name })).toEqual({ name: PRODUCT_MESSAGES.name });
    });

    it.each(["", "  \n "])("rejects the description %j", (description) => {
        expect(validateProduct({ ...ok, description })).toEqual({
            description: PRODUCT_MESSAGES.description,
        });
    });

    it.each(["", "  ", "abc", "1e999", "0x10", "1,5", "Infinity", "NaN"])(
        "rejects the price %j as not a number",
        (price) => {
            expect(validateProduct({ ...ok, price })).toEqual({ price: "Price must be a number." });
        },
    );

    it.each(["0", "0.00", " 0 ", "-1", "-0.01", "-.5"])(
        "rejects the price %j with the exact line for 0 or less",
        (price) => {
            expect(validateProduct({ ...ok, price })).toEqual({
                price: "Price must be more than 0.",
            });
        },
    );

    it.each(["12.5", " 7 ", ".5", "0.01", "1800"])("accepts the price %j", (price) => {
        expect(validateProduct({ ...ok, price })).toEqual({});
    });

    it("reports every bad field at once", () => {
        expect(validateProduct({ name: "", description: "", price: "-1" })).toEqual({
            name: PRODUCT_MESSAGES.name,
            description: PRODUCT_MESSAGES.description,
            price: PRODUCT_MESSAGES.priceZero,
        });
    });
});

describe("toPayload", () => {
    it("trims the strings and sends the price as a number", () => {
        const body = toPayload({ name: "  Gyokuro ", description: " Shaded. ", price: " 24.50 " });
        expect(body).toEqual({ name: "Gyokuro", description: "Shaded.", price: 24.5 });
        expect(typeof body.price).toBe("number");
    });

    it("keeps the number as typed", () => {
        expect(toPayload({ ...ok, price: "0.50" }).price).toBe(0.5);
    });
});
