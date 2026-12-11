import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    allProducts,
    createdProduct201,
    forbidden403,
    invalidIdError,
    nameRequired400,
    notFoundError,
    priceInvalid400,
    updated200,
} from "../../mocks/products.js";
import { createProduct, listAll, updateProduct } from "./admin.api.js";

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

describe("admin.api createProduct", () => {
    const body = { name: "Gyokuro 40g", description: "Shaded for three weeks.", price: 2400 };

    it("calls POST /products once with the price as a number and returns the 201 body", async () => {
        const calls = [];
        const sent = [];
        const inner = fakeAdapter(
            { "POST /products": { status: 201, data: createdProduct201 } },
            calls,
        );
        api.defaults.adapter = (config) => {
            sent.push(JSON.parse(config.data));
            return inner(config);
        };
        expect(await createProduct(body)).toEqual(createdProduct201);
        expect(calls).toEqual(["POST /products"]);
        expect(sent).toEqual([body]);
        expect(typeof sent[0].price).toBe("number");
    });

    it("rejects with the server's 400 { error }", async () => {
        api.defaults.adapter = fakeAdapter({
            "POST /products": { status: 400, data: nameRequired400 },
        });
        const err = await createProduct({ ...body, name: "" }).catch((e) => e);
        expect(err.response.status).toBe(400);
        expect(err.response.data).toEqual(nameRequired400);
    });

    it("rejects with the server's 403 body for a shopper", async () => {
        api.defaults.adapter = fakeAdapter({
            "POST /products": { status: 403, data: forbidden403 },
        });
        const err = await createProduct(body).catch((e) => e);
        expect(err.response.status).toBe(403);
        expect(err.response.data).toEqual(forbidden403);
    });
});

describe("admin.api updateProduct", () => {
    const id = allProducts[0]._id;
    const route = `PATCH /products/${id}/update`;
    const body = { name: "Ceremonial Uji 30g", description: "New text.", price: 19.5 };

    it("calls PATCH /products/<id>/update once with the price as a number and returns the 200 body", async () => {
        const calls = [];
        const sent = [];
        const inner = fakeAdapter({ [route]: { status: 200, data: updated200 } }, calls);
        api.defaults.adapter = (config) => {
            sent.push(JSON.parse(config.data));
            return inner(config);
        };
        expect(await updateProduct(id, body)).toEqual(updated200);
        expect(calls).toEqual([route]);
        expect(sent).toEqual([body]);
        expect(typeof sent[0].price).toBe("number");
    });

    it.each([
        [400, nameRequired400],
        [400, priceInvalid400],
        [400, invalidIdError],
        [403, forbidden403],
        [404, notFoundError],
    ])("rejects with the server's %i body", async (status, data) => {
        api.defaults.adapter = fakeAdapter({ [route]: { status, data } });
        const err = await updateProduct(id, body).catch((e) => e);
        expect(err.response.status).toBe(status);
        expect(err.response.data).toEqual(data);
    });
});
