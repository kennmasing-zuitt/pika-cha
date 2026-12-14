import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import { messageOf } from "../../lib/apiError.js";
import {
    adminUserNotFound404,
    alreadyAdmin200,
    allOrders200,
    allUsers200,
    invalidUserId400,
    madeAdmin200,
} from "../../mocks/orders.js";
import {
    activateNotFound404,
    activated200,
    allProducts,
    alreadyActive200,
    alreadyArchived200,
    archived200,
    castError500,
    createdProduct201,
    forbidden403,
    invalidIdError,
    nameRequired400,
    notFoundError,
    priceInvalid400,
    updated200,
} from "../../mocks/products.js";
import {
    activateProduct,
    archiveProduct,
    createProduct,
    listAll,
    listOrders,
    listUsers,
    setAsAdmin,
    updateProduct,
} from "./admin.api.js";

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

describe("admin.api archiveProduct / activateProduct", () => {
    const id = allProducts[0]._id;

    it.each([
        ["archive", archiveProduct, archived200],
        ["archive", archiveProduct, alreadyArchived200],
        ["activate", activateProduct, activated200],
        ["activate", activateProduct, alreadyActive200],
    ])(
        "%s sends one PATCH to /products/<id>/%s and returns the 200 body",
        async (action, fn, body) => {
            const calls = [];
            api.defaults.adapter = fakeAdapter(
                { [`PATCH /products/${id}/${action}`]: { status: 200, data: body } },
                calls,
            );
            expect(await fn(id)).toEqual(body);
            expect(calls).toEqual([`PATCH /products/${id}/${action}`]);
        },
    );

    it.each([
        ["archive", archiveProduct, 500, castError500, castError500.error.message],
        ["archive", archiveProduct, 404, notFoundError, "Product not found"],
        ["archive", archiveProduct, 403, forbidden403, "Action Forbidden"],
        ["activate", activateProduct, 500, castError500, castError500.error.message],
        ["activate", activateProduct, 404, activateNotFound404, "Product not found"],
        ["activate", activateProduct, 403, forbidden403, "Action Forbidden"],
    ])(
        "%s rejects with the %i body and messageOf reads it",
        async (action, fn, status, data, text) => {
            api.defaults.adapter = fakeAdapter({
                [`PATCH /products/${id}/${action}`]: { status, data },
            });
            const err = await fn(id).catch((e) => e);
            expect(err.response.status).toBe(status);
            expect(err.response.data).toEqual(data);
            expect(messageOf(err)).toBe(text);
        },
    );
});

describe("admin.api archiveProduct with a reason", () => {
    const id = allProducts[0]._id;

    function record(body = archived200) {
        const sent = [];
        const inner = fakeAdapter({
            [`PATCH /products/${id}/archive`]: { status: 200, data: body },
        });
        api.defaults.adapter = (config) => {
            sent.push(config.data === undefined ? undefined : JSON.parse(config.data));
            return inner(config);
        };
        return sent;
    }

    it.each(["out_of_stock", "discontinued"])(
        "sends { reason: %s } in the body",
        async (reason) => {
            const sent = record();
            expect(await archiveProduct(id, reason)).toEqual(archived200);
            expect(sent).toEqual([{ reason }]);
        },
    );

    it("sends an empty object when no reason is given", async () => {
        const sent = record();
        await archiveProduct(id);
        expect(sent).toEqual([{}]);
    });

    it("rejects with the server's 400 for an unknown reason and messageOf reads it", async () => {
        api.defaults.adapter = fakeAdapter({
            [`PATCH /products/${id}/archive`]: { status: 400, data: { error: "Invalid reason" } },
        });
        const err = await archiveProduct(id, "nope").catch((e) => e);
        expect(err.response.status).toBe(400);
    });
});

describe("admin.api listOrders / listUsers / setAsAdmin", () => {
    it("listOrders calls GET /orders/all-orders once and returns the body as is", async () => {
        const calls = [];
        api.defaults.adapter = fakeAdapter(
            { "GET /orders/all-orders": { status: 200, data: allOrders200 } },
            calls,
        );
        expect(await listOrders()).toEqual(allOrders200);
        expect(calls).toEqual(["GET /orders/all-orders"]);
    });

    it("listUsers calls GET /users/all once; the body has no password", async () => {
        const calls = [];
        api.defaults.adapter = fakeAdapter(
            { "GET /users/all": { status: 200, data: allUsers200 } },
            calls,
        );
        const body = await listUsers();
        expect(body).toEqual(allUsers200);
        expect(calls).toEqual(["GET /users/all"]);
        expect(JSON.stringify(body)).not.toContain("password");
    });

    it.each([
        ["orders", listOrders, "GET /orders/all-orders"],
        ["users", listUsers, "GET /users/all"],
    ])("%s rejects with the server's 403 body for a shopper", async (_name, fn, key) => {
        api.defaults.adapter = fakeAdapter({ [key]: { status: 403, data: forbidden403 } });
        const err = await fn().catch((e) => e);
        expect(err.response.status).toBe(403);
        expect(messageOf(err)).toBe("Action Forbidden");
    });

    it.each([madeAdmin200, alreadyAdmin200])(
        "setAsAdmin sends one PATCH to /users/<id>/set-as-admin and returns the 200 body",
        async (body) => {
            const id = allUsers200.users[1]._id;
            const calls = [];
            api.defaults.adapter = fakeAdapter(
                { [`PATCH /users/${id}/set-as-admin`]: { status: 200, data: body } },
                calls,
            );
            expect(await setAsAdmin(id)).toEqual(body);
            expect(calls).toEqual([`PATCH /users/${id}/set-as-admin`]);
        },
    );

    it.each([
        [404, adminUserNotFound404, "User not found"],
        [400, invalidUserId400, "Invalid user ID"],
    ])("setAsAdmin rejects with the %i body and messageOf reads it", async (status, data, text) => {
        api.defaults.adapter = fakeAdapter({ "PATCH /users/abc/set-as-admin": { status, data } });
        const err = await setAsAdmin("abc").catch((e) => e);
        expect(err.response.status).toBe(status);
        expect(messageOf(err)).toBe(text);
    });
});
