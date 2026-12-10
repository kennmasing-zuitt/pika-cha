import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { messageOf } from "../../lib/apiError.js";
import { fakeAdapter } from "../../mocks/http.js";
import { activeProducts, serverError } from "../../mocks/products.js";
import { listActive } from "./catalog.api.js";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

describe("listActive", () => {
    it("asks GET /products/active and returns the array", async () => {
        const calls = [];
        api.defaults.adapter = fakeAdapter(
            { "GET /products/active": { status: 200, data: activeProducts } },
            calls,
        );
        const products = await listActive();
        expect(calls).toEqual(["GET /products/active"]);
        expect(products).toEqual(activeProducts);
    });

    it("rejects on a 500 and the message can be read", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /products/active": { status: 500, data: serverError },
        });
        const err = await listActive().catch((e) => e);
        expect(err.response.status).toBe(500);
        expect(messageOf(err)).toBe("Internal Server Error");
    });
});
