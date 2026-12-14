import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import { myOrders200, myOrders404 } from "../../mocks/orders.js";
import { forbidden403, serverError } from "../../mocks/products.js";
import { getMyOrders } from "./orders.api.js";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

describe("getMyOrders", () => {
    it("asks GET /orders/my-orders and returns the orders array", async () => {
        const calls = [];
        api.defaults.adapter = fakeAdapter(
            { "GET /orders/my-orders": { status: 200, data: myOrders200 } },
            calls,
        );
        expect(await getMyOrders()).toEqual(myOrders200.orders);
        expect(calls).toEqual(["GET /orders/my-orders"]);
    });

    it("turns the 404 `No orders found` into an empty list", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /orders/my-orders": { status: 404, data: myOrders404 },
        });
        expect(await getMyOrders()).toEqual([]);
    });

    it.each([
        [403, forbidden403],
        [500, serverError],
    ])("rethrows a %s", async (status, data) => {
        api.defaults.adapter = fakeAdapter({ "GET /orders/my-orders": { status, data } });
        const err = await getMyOrders().catch((e) => e);
        expect(err.response.status).toBe(status);
    });
});
