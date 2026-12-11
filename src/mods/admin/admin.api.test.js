import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import { allProducts, forbidden403 } from "../../mocks/products.js";
import { listAll } from "./admin.api.js";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

describe("admin.api listAll", () => {
    it("calls GET /products/all and returns the body as is", async () => {
        const calls = [];
        api.defaults.adapter = fakeAdapter(
            { "GET /products/all": { status: 200, data: allProducts } },
            calls,
        );
        expect(await listAll()).toEqual(allProducts);
        expect(calls).toEqual(["GET /products/all"]);
    });

    it("rejects with the server's 403 body for a shopper", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /products/all": { status: 403, data: forbidden403 },
        });
        const err = await listAll().catch((e) => e);
        expect(err.response.status).toBe(403);
        expect(err.response.data).toEqual(forbidden403);
    });
});
