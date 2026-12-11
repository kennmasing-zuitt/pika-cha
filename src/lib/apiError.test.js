import { describe, expect, it } from "vitest";
import { messageOf } from "./apiError.js";

const failure = (data) => ({ response: { status: 400, data } });

describe("messageOf", () => {
    it("reads { message }", () => {
        expect(messageOf(failure({ message: "No email found" }))).toBe("No email found");
    });

    it("reads { error: string }", () => {
        expect(messageOf(failure({ error: "Product not found" }))).toBe("Product not found");
    });

    it("reads { error: { message } }", () => {
        expect(messageOf(failure({ error: { message: "Internal Server Error" } }))).toBe(
            "Internal Server Error",
        );
    });

    it("falls back when there is no response", () => {
        expect(messageOf(new Error("Network Error"))).toBe("Something went wrong. Try again.");
        expect(messageOf(new Error("x"), "Custom")).toBe("Custom");
    });
});
