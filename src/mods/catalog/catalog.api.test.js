import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { messageOf } from "../../lib/apiError.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    activeProducts,
    invalidIdError,
    notFoundError,
    oneProduct,
    serverError,
} from "../../mocks/products.js";
import { getProduct, listActive } from "./catalog.api.js";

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

describe("getProduct", () => {
    it("asks GET /products/:id and returns the product", async () => {
        const calls = [];
        api.defaults.adapter = fakeAdapter(
            { [`GET /products/${oneProduct._id}`]: { status: 200, data: oneProduct } },
            calls,
        );
        expect(await getProduct(oneProduct._id)).toEqual(oneProduct);
        expect(calls).toEqual([`GET /products/${oneProduct._id}`]);
    });

    it("rejects a 404 with the server's text", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /products/missing": { status: 404, data: notFoundError },
        });
        const err = await getProduct("missing").catch((e) => e);
        expect(err.response.status).toBe(404);
        expect(messageOf(err)).toBe("Product not found");
    });

    it("rejects a 400 with the server's text", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /products/nope": { status: 400, data: invalidIdError },
        });
        const err = await getProduct("nope").catch((e) => e);
        expect(err.response.status).toBe(400);
        expect(messageOf(err)).toBe("Invalid product ID");
    });
});
