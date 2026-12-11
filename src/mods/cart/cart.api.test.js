import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    addedCart201,
    cartNotFound404,
    cartWithItems200,
    quantityInvalid400,
} from "../../mocks/cart.js";
import { serverError } from "../../mocks/products.js";
import { addToCart, getCart } from "./cart.api.js";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

describe("getCart", () => {
    it("returns the cart on 200", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /cart/get-cart": { status: 200, data: cartWithItems200 },
        });
        expect(await getCart()).toEqual(cartWithItems200.cart);
    });

    it("returns null on 404 (no cart yet)", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /cart/get-cart": { status: 404, data: cartNotFound404 },
        });
        expect(await getCart()).toBeNull();
    });

    it("rethrows any other error", async () => {
        api.defaults.adapter = fakeAdapter({
            "GET /cart/get-cart": { status: 500, data: serverError },
        });
        await expect(getCart()).rejects.toMatchObject({ response: { status: 500 } });
    });
});

describe("addToCart", () => {
    it("sends exactly productId, quantity and subtotal and returns the 201 body", async () => {
        let sent;
        const inner = fakeAdapter({
            "POST /cart/add-to-cart": { status: 201, data: addedCart201 },
        });
        api.defaults.adapter = (config) => {
            sent = JSON.parse(config.data);
            return inner(config);
        };
        const body = await addToCart({ productId: "p1", quantity: 2, subtotal: 3600 });
        expect(sent).toEqual({ productId: "p1", quantity: 2, subtotal: 3600 });
        expect(body).toEqual(addedCart201);
    });

    it("rejects with the server's 400", async () => {
        api.defaults.adapter = fakeAdapter({
            "POST /cart/add-to-cart": { status: 400, data: quantityInvalid400 },
        });
        await expect(
            addToCart({ productId: "p1", quantity: 0, subtotal: 0 }),
        ).rejects.toMatchObject({
            response: { status: 400, data: quantityInvalid400 },
        });
    });
});
