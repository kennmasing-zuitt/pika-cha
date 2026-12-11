import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    addedCart201,
    cartNotFound404,
    cartNotFoundOnClear404,
    cartWithItems200,
    checkedOut201,
    cleared200,
    invalidProductId400,
    itemNotFound404,
    noItemsInCart404,
    noItemsToCheckout404,
    quantityInvalid400,
    quantityUpdatedUp200,
    removedFirst200,
} from "../../mocks/cart.js";
import { serverError } from "../../mocks/products.js";
import {
    addToCart,
    checkoutRequest,
    clearCartRequest,
    getCart,
    removeFromCart,
    updateCartQuantity,
} from "./cart.api.js";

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

describe("updateCartQuantity", () => {
    it("sends exactly productId and newQuantity and returns the 200 body", async () => {
        let sent;
        let method;
        const inner = fakeAdapter({
            "PATCH /cart/update-cart-quantity": { status: 200, data: quantityUpdatedUp200 },
        });
        api.defaults.adapter = (config) => {
            sent = JSON.parse(config.data);
            method = config.method;
            return inner(config);
        };
        const body = await updateCartQuantity({ productId: "p1", newQuantity: 3 });
        expect(method).toBe("patch");
        expect(sent).toEqual({ productId: "p1", newQuantity: 3 });
        expect(body).toEqual(quantityUpdatedUp200);
    });

    it("rejects with the server's 400", async () => {
        api.defaults.adapter = fakeAdapter({
            "PATCH /cart/update-cart-quantity": { status: 400, data: quantityInvalid400 },
        });
        await expect(updateCartQuantity({ productId: "p1", newQuantity: 0 })).rejects.toMatchObject(
            { response: { status: 400, data: quantityInvalid400 } },
        );
    });

    it("rejects with the server's 404", async () => {
        api.defaults.adapter = fakeAdapter({
            "PATCH /cart/update-cart-quantity": { status: 404, data: itemNotFound404 },
        });
        await expect(updateCartQuantity({ productId: "p1", newQuantity: 2 })).rejects.toMatchObject(
            { response: { status: 404, data: itemNotFound404 } },
        );
    });
});

describe("removeFromCart", () => {
    const url = "/cart/6650a1b2c3d4e5f607182962/remove-from-cart";

    it("sends a PATCH to /cart/<id>/remove-from-cart with no body and returns the 200 body", async () => {
        let seen;
        const inner = fakeAdapter({ [`PATCH ${url}`]: { status: 200, data: removedFirst200 } });
        api.defaults.adapter = (config) => {
            seen = config;
            return inner(config);
        };
        const body = await removeFromCart("6650a1b2c3d4e5f607182962");
        expect(seen.method).toBe("patch");
        expect(seen.url).toBe(url);
        expect(seen.data).toBeUndefined();
        expect(body).toEqual(removedFirst200);
    });

    it("rejects with the server's 400 { error }", async () => {
        api.defaults.adapter = fakeAdapter({
            "PATCH /cart/nope/remove-from-cart": { status: 400, data: invalidProductId400 },
        });
        await expect(removeFromCart("nope")).rejects.toMatchObject({
            response: { status: 400, data: invalidProductId400 },
        });
    });

    it("rejects with the server's 404 { message }", async () => {
        api.defaults.adapter = fakeAdapter({
            [`PATCH ${url}`]: { status: 404, data: itemNotFound404 },
        });
        await expect(removeFromCart("6650a1b2c3d4e5f607182962")).rejects.toMatchObject({
            response: { status: 404, data: itemNotFound404 },
        });
    });
});

describe("clearCartRequest", () => {
    it("sends PUT /cart/clear-cart with no body and returns the 200 body", async () => {
        let seen;
        const inner = fakeAdapter({ "PUT /cart/clear-cart": { status: 200, data: cleared200 } });
        api.defaults.adapter = (config) => {
            seen = config;
            return inner(config);
        };
        const body = await clearCartRequest();
        expect(seen.method).toBe("put");
        expect(seen.url).toBe("/cart/clear-cart");
        expect(seen.data).toBeUndefined();
        expect(body).toEqual(cleared200);
    });

    it("rejects with the server's 404 { message }", async () => {
        api.defaults.adapter = fakeAdapter({
            "PUT /cart/clear-cart": { status: 404, data: noItemsInCart404 },
        });
        await expect(clearCartRequest()).rejects.toMatchObject({
            response: { status: 404, data: noItemsInCart404 },
        });
    });
});

describe("checkoutRequest", () => {
    it("sends POST /orders/checkout with no body and returns the 201 body", async () => {
        let seen;
        const inner = fakeAdapter({
            "POST /orders/checkout": { status: 201, data: checkedOut201 },
        });
        api.defaults.adapter = (config) => {
            seen = config;
            return inner(config);
        };
        const body = await checkoutRequest();
        expect(seen.method).toBe("post");
        expect(seen.url).toBe("/orders/checkout");
        expect(seen.data).toBeUndefined();
        expect(body).toEqual(checkedOut201);
    });

    it.each([
        ["No Items to Checkout.", noItemsToCheckout404],
        ["Cart not found.", cartNotFoundOnClear404],
    ])("rejects with the server's 404 %s", async (_text, data) => {
        api.defaults.adapter = fakeAdapter({ "POST /orders/checkout": { status: 404, data } });
        await expect(checkoutRequest()).rejects.toMatchObject({ response: { status: 404, data } });
    });
});
