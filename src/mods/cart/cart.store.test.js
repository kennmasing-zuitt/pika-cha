import { flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import {
    cartAtCap200,
    cartNotFound404,
    cartNotFoundOnClear404,
    cartEmptyList200,
    cartWithItems200,
    checkedOut201,
    cleared200,
    invalidProductId400,
    limitedSupply400,
    productNotAvailable400,
    unavailableItems400,
    itemNotFound404,
    noItemsInCart404,
    noItemsToCheckout404,
    quantityInvalid400,
    quantityUpdatedUp200,
    removedFirst200,
    removedLast200,
} from "../../mocks/cart.js";
import { fakeAdapter } from "../../mocks/http.js";
import { activeProducts, serverError } from "../../mocks/products.js";
import { adminDetails, shopperDetails } from "../../mocks/users.js";
import { useAuthStore } from "../auth/auth.store.js";
import { useCartStore } from "./cart.store.js";

const original = api.defaults.adapter;
const [product] = activeProducts;

let calls;
beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    calls = [];
});
afterEach(() => {
    api.defaults.adapter = original;
});

const serve = (routes) => {
    api.defaults.adapter = fakeAdapter(routes, calls);
};
const cartCalls = () => calls.filter((c) => c.includes("/cart/"));
const getOk = { "GET /cart/get-cart": { status: 200, data: cartWithItems200 } };

// Builds the cart store before the user exists, like the app does, then signs in.
async function signIn(details) {
    const auth = useAuthStore();
    const cart = useCartStore();
    auth.user = details;
    await flushPromises();
    return { auth, cart };
}

describe("cart store", () => {
    it("counts the total quantity over all lines", async () => {
        serve(getOk);
        const { cart } = await signIn(shopperDetails);
        expect(cart.count).toBe(3);
    });

    it("counts 0 with no cart", () => {
        const cart = useCartStore();
        expect(cart.count).toBe(0);
    });

    it("loads once when a shopper signs in", async () => {
        serve(getOk);
        await signIn(shopperDetails);
        expect(cartCalls()).toEqual(["GET /cart/get-cart"]);
    });

    it("treats 404 as an empty cart", async () => {
        serve({ "GET /cart/get-cart": { status: 404, data: cartNotFound404 } });
        const { cart } = await signIn(shopperDetails);
        expect(cart.count).toBe(0);
    });

    it("keeps the old count when a load fails", async () => {
        serve(getOk);
        const { cart } = await signIn(shopperDetails);
        serve({ "GET /cart/get-cart": { status: 500, data: serverError } });
        await cart.load();
        expect(cart.count).toBe(3);
    });

    it("loaded flips after a 404 and after a 200", async () => {
        serve({ "GET /cart/get-cart": { status: 404, data: cartNotFound404 } });
        const { cart } = await signIn(shopperDetails);
        expect(cart.loaded).toBe(true);
        expect(cart.error).toBe("");
        setActivePinia(createPinia());
        serve(getOk);
        const second = await signIn(shopperDetails);
        expect(second.cart.loaded).toBe(true);
        expect(second.cart.loading).toBe(false);
    });

    it("sets error on a 500 and keeps the old cart", async () => {
        serve(getOk);
        const { cart } = await signIn(shopperDetails);
        serve({ "GET /cart/get-cart": { status: 500, data: serverError } });
        await cart.load();
        expect(cart.error).toBe("Internal Server Error");
        expect(cart.count).toBe(3);
        serve(getOk);
        await cart.load();
        expect(cart.error).toBe("");
    });

    it("clear() resets cart, loaded, loading and error", async () => {
        serve({ "GET /cart/get-cart": { status: 500, data: serverError } });
        const { cart } = await signIn(shopperDetails);
        expect(cart.error).not.toBe("");
        cart.clear();
        expect(cart.cart).toBeNull();
        expect([cart.loaded, cart.loading, cart.error]).toEqual([false, false, ""]);
    });

    it("makes no cart call for an admin or a guest", async () => {
        serve(getOk);
        await signIn(adminDetails);
        useCartStore();
        expect(cartCalls()).toEqual([]);
        setActivePinia(createPinia());
        useCartStore();
        await flushPromises();
        expect(cartCalls()).toEqual([]);
    });

    it("clears on logout", async () => {
        serve(getOk);
        const { auth, cart } = await signIn(shopperDetails);
        expect(cart.count).toBe(3);
        auth.logout();
        await flushPromises();
        expect(cart.count).toBe(0);
    });

    it("add sends quantity x price as subtotal", async () => {
        let body;
        const inner = fakeAdapter(
            {
                "GET /cart/get-cart": { status: 404, data: cartNotFound404 },
                "POST /cart/add-to-cart": {
                    status: 201,
                    data: { message: "ok", cart: cartWithItems200.cart },
                },
            },
            calls,
        );
        api.defaults.adapter = (config) => {
            if (config.method === "post") body = JSON.parse(config.data);
            return inner(config);
        };
        const { cart } = await signIn(shopperDetails);
        expect(cart.count).toBe(0);
        await cart.add(product, 2);
        expect(body).toEqual({ productId: product._id, quantity: 2, subtotal: 3600 });
    });

    it("adding 2 then 1 of one product shows 3 (the server accumulates)", async () => {
        let quantity = 0;
        const line = (q) => ({
            cart: {
                cartItems: [{ productId: product._id, quantity: q, subtotal: q * product.price }],
                totalPrice: q * product.price,
            },
        });
        api.defaults.adapter = async (config) => {
            const url = `${config.method.toUpperCase()} ${config.url}`;
            calls.push(url);
            if (url === "POST /cart/add-to-cart") {
                quantity += JSON.parse(config.data).quantity;
                return {
                    status: 201,
                    data: { message: "ok", ...line(quantity) },
                    headers: {},
                    config,
                };
            }
            if (quantity === 0) {
                const error = new Error("404");
                error.response = { status: 404, data: cartNotFound404 };
                throw error;
            }
            return { status: 200, data: line(quantity), headers: {}, config };
        };
        const { cart } = await signIn(shopperDetails);
        await cart.add(product, 2);
        expect(cart.count).toBe(2);
        await cart.add(product, 1);
        expect(cart.count).toBe(3);
    });

    describe("setQuantity", () => {
        const patchOk = { status: 200, data: quantityUpdatedUp200 };
        const patches = () => calls.filter((c) => c.startsWith("PATCH"));
        // The PATCH answers when release() is called; every other route answers at once.
        function hold(routes) {
            const inner = fakeAdapter(routes, calls);
            let release;
            api.defaults.adapter = async (config) => {
                if (config.method === "patch") {
                    await new Promise((resolve) => (release = resolve));
                }
                return inner(config);
            };
            return () => release();
        }

        it("stores the server's updatedCart and the count follows, then reloads", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            // The reload fails here, so what the store holds can only come from the PATCH answer.
            serve({
                "GET /cart/get-cart": { status: 500, data: serverError },
                "PATCH /cart/update-cart-quantity": patchOk,
            });
            calls.length = 0;
            expect(await cart.setQuantity(product._id, 3)).toBe(true);
            expect(cart.cart).toEqual(quantityUpdatedUp200.updatedCart);
            expect(cart.count).toBe(4);
            expect(calls).toEqual(["PATCH /cart/update-cart-quantity", "GET /cart/get-cart"]);
        });

        it("uses updatedCart as sent, with no recompute of subtotal or total", async () => {
            const odd = structuredClone(quantityUpdatedUp200);
            odd.updatedCart.totalPrice = 7777;
            odd.updatedCart.cartItems[0].subtotal = 5401;
            // Reload gives the same answer, so what the store holds is what the server said.
            serve({
                "GET /cart/get-cart": { status: 200, data: { cart: odd.updatedCart } },
                "PATCH /cart/update-cart-quantity": { status: 200, data: odd },
            });
            const { cart } = await signIn(shopperDetails);
            await cart.setQuantity(product._id, 3);
            expect(cart.cart.totalPrice).toBe(7777);
            expect(cart.cart.cartItems[0].subtotal).toBe(5401);
            expect(cart.count).toBe(4);
        });

        it("sends one PATCH with exactly productId and newQuantity", async () => {
            let body;
            const inner = fakeAdapter(
                { ...getOk, "PATCH /cart/update-cart-quantity": patchOk },
                calls,
            );
            api.defaults.adapter = (config) => {
                if (config.method === "patch") body = JSON.parse(config.data);
                return inner(config);
            };
            const { cart } = await signIn(shopperDetails);
            await cart.setQuantity(product._id, 3);
            expect(patches()).toHaveLength(1);
            expect(body).toEqual({ productId: product._id, newQuantity: 3 });
        });

        it("sets updating while pending and clears it after success", async () => {
            const release = hold({ ...getOk, "PATCH /cart/update-cart-quantity": patchOk });
            const { cart } = await signIn(shopperDetails);
            const done = cart.setQuantity(product._id, 3);
            await flushPromises();
            expect(cart.updating).toBe(product._id);
            release();
            await done;
            expect(cart.updating).toBe("");
        });

        it("refuses a second change while one runs", async () => {
            const release = hold({ ...getOk, "PATCH /cart/update-cart-quantity": patchOk });
            const { cart } = await signIn(shopperDetails);
            const first = cart.setQuantity(product._id, 3);
            await flushPromises();
            expect(await cart.setQuantity(product._id, 4)).toBe(false);
            release();
            await first;
            expect(patches()).toHaveLength(1);
        });

        it.each([
            ["404 Item not found in cart", 404, itemNotFound404, "Item not found in cart"],
            [
                "400 Quantity must be a positive integer",
                400,
                quantityInvalid400,
                "Quantity must be a positive integer",
            ],
        ])(
            "on %s keeps the old cart, sets the row error and clears updating",
            async (_n, status, data, message) => {
                serve({ ...getOk, "PATCH /cart/update-cart-quantity": { status, data } });
                const { cart } = await signIn(shopperDetails);
                expect(await cart.setQuantity(product._id, 3)).toBe(false);
                expect(cart.cart).toEqual(cartWithItems200.cart);
                expect(cart.count).toBe(3);
                expect(cart.rowErrors).toEqual({ [product._id]: message });
                expect(cart.updating).toBe("");
                expect(calls.filter((c) => c === "GET /cart/get-cart")).toHaveLength(1);
            },
        );

        it("clears the row error after the next success", async () => {
            serve({
                ...getOk,
                "PATCH /cart/update-cart-quantity": { status: 404, data: itemNotFound404 },
            });
            const { cart } = await signIn(shopperDetails);
            await cart.setQuantity(product._id, 3);
            expect(cart.rowErrors[product._id]).toBe("Item not found in cart");
            serve({ ...getOk, "PATCH /cart/update-cart-quantity": patchOk });
            await cart.setQuantity(product._id, 3);
            expect(cart.rowErrors).toEqual({});
        });

        it.each([[0], [-1], [1.5], ["2"], [NaN], [undefined], [null]])(
            "sends no request for %s",
            async (value) => {
                serve({ ...getOk, "PATCH /cart/update-cart-quantity": patchOk });
                const { cart } = await signIn(shopperDetails);
                expect(await cart.setQuantity(product._id, value)).toBe(false);
                expect(patches()).toEqual([]);
                expect(cart.updating).toBe("");
            },
        );

        it("logout clears rowErrors and updating", async () => {
            serve({
                ...getOk,
                "PATCH /cart/update-cart-quantity": { status: 404, data: itemNotFound404 },
            });
            const { auth, cart } = await signIn(shopperDetails);
            await cart.setQuantity(product._id, 3);
            expect(cart.rowErrors).not.toEqual({});
            auth.logout();
            await flushPromises();
            expect(cart.rowErrors).toEqual({});
            expect(cart.updating).toBe("");
        });
    });

    describe("remove", () => {
        const removeUrl = `PATCH /cart/${product._id}/remove-from-cart`;
        const removes = () => calls.filter((c) => c.includes("remove-from-cart"));
        const afterRemove = {
            "GET /cart/get-cart": { status: 200, data: { cart: removedFirst200.updatedCart } },
        };

        it("takes the cart from updatedCart, drops the count, sends one PATCH then one GET", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            expect(cart.count).toBe(3);
            calls.length = 0;
            serve({ ...afterRemove, [removeUrl]: { status: 200, data: removedFirst200 } });
            expect(await cart.remove(product._id)).toBe(true);
            expect(cart.cart.cartItems.map((i) => i.productId)).not.toContain(product._id);
            expect(cart.cart.totalPrice).toBe(1200);
            expect(cart.count).toBe(1);
            expect(cartCalls()).toEqual([removeUrl, "GET /cart/get-cart"]);
            expect(removes()).toHaveLength(1);
        });

        it("a second call while one is running sends nothing", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            let release;
            let sent = 0;
            const inner = fakeAdapter(
                { ...afterRemove, [removeUrl]: { status: 200, data: removedFirst200 } },
                calls,
            );
            api.defaults.adapter = async (config) => {
                if (config.method === "patch") {
                    sent += 1;
                    await new Promise((r) => (release = r));
                }
                return inner(config);
            };
            const first = cart.remove(product._id);
            expect(cart.updating).toBe(product._id);
            expect(await cart.remove(product._id)).toBe(false);
            expect(await cart.remove("6650a1b2c3d4e5f607182963")).toBe(false);
            await flushPromises();
            expect(sent).toBe(1);
            release();
            expect(await first).toBe(true);
            expect(cart.updating).toBe("");
        });

        it("keeps the old cart and shows the server text on a 404", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({ ...getOk, [removeUrl]: { status: 404, data: itemNotFound404 } });
            expect(await cart.remove(product._id)).toBe(false);
            expect(cart.rowErrors[product._id]).toBe("Item not found in cart");
            expect(cart.count).toBe(3);
            expect(cart.updating).toBe("");
        });

        it("uses the { error } text of a 400", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({ ...getOk, [removeUrl]: { status: 400, data: invalidProductId400 } });
            await cart.remove(product._id);
            expect(cart.rowErrors[product._id]).toBe("Invalid product ID");
        });

        it("clears that row's old error on success", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({ ...getOk, [removeUrl]: { status: 404, data: itemNotFound404 } });
            await cart.remove(product._id);
            serve({ ...afterRemove, [removeUrl]: { status: 200, data: removedFirst200 } });
            await cart.remove(product._id);
            expect(cart.rowErrors).toEqual({});
        });

        it("removing the last line leaves count 0 and an empty cartItems", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({
                "GET /cart/get-cart": { status: 200, data: { cart: removedLast200.updatedCart } },
                [removeUrl]: { status: 200, data: removedLast200 },
            });
            expect(await cart.remove(product._id)).toBe(true);
            expect(cart.cart.cartItems).toEqual([]);
            expect(cart.count).toBe(0);
            expect(cart.cart.totalPrice).toBe(0);
        });
    });

    describe("emptyCart", () => {
        const clearUrl = "PUT /cart/clear-cart";
        const clears = () => calls.filter((c) => c === clearUrl);
        const afterClear = {
            "GET /cart/get-cart": { status: 200, data: { cart: cleared200.cart } },
        };

        it("200: empties the cart, count 0, one PUT then one GET", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            expect(cart.count).toBe(3);
            calls.length = 0;
            serve({ ...afterClear, [clearUrl]: { status: 200, data: cleared200 } });
            expect(await cart.emptyCart()).toBe(true);
            expect(cart.cart.cartItems).toEqual([]);
            expect(cart.cart.totalPrice).toBe(0);
            expect(cart.count).toBe(0);
            expect(cart.clearError).toBe("");
            expect(cart.clearing).toBe(false);
            expect(cartCalls()).toEqual([clearUrl, "GET /cart/get-cart"]);
        });

        it.each([
            ["No items in cart.", noItemsInCart404],
            ["Cart not found.", cartNotFoundOnClear404],
        ])("404 %s: empty cart, no error, returns true", async (_text, body) => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({
                "GET /cart/get-cart": { status: 404, data: cartNotFound404 },
                [clearUrl]: { status: 404, data: body },
            });
            expect(await cart.emptyCart()).toBe(true);
            expect(cart.count).toBe(0);
            expect(cart.clearError).toBe("");
            expect(cart.error).toBe("");
            expect(clears()).toHaveLength(1);
        });

        it("500: keeps the old cart, sets clearError, returns false", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({ ...getOk, [clearUrl]: { status: 500, data: serverError } });
            expect(await cart.emptyCart()).toBe(false);
            expect(cart.count).toBe(3);
            expect(cart.clearError).toBe("Internal Server Error");
            expect(cart.clearing).toBe(false);
        });

        it("a second call while one is running sends no second PUT", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            let release;
            let sent = 0;
            const inner = fakeAdapter(
                { ...afterClear, [clearUrl]: { status: 200, data: cleared200 } },
                calls,
            );
            api.defaults.adapter = async (config) => {
                if (config.method === "put") {
                    sent += 1;
                    await new Promise((r) => (release = r));
                }
                return inner(config);
            };
            const first = cart.emptyCart();
            expect(cart.clearing).toBe(true);
            expect(await cart.emptyCart()).toBe(false);
            await flushPromises();
            expect(sent).toBe(1);
            release();
            expect(await first).toBe(true);
            expect(cart.clearing).toBe(false);
        });

        it("does nothing while a line is changing", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            cart.updating = product._id;
            expect(await cart.emptyCart()).toBe(false);
            expect(clears()).toHaveLength(0);
        });

        it("logout resets clearing and clearError", async () => {
            serve(getOk);
            const { auth, cart } = await signIn(shopperDetails);
            serve({ ...getOk, [clearUrl]: { status: 500, data: serverError } });
            await cart.emptyCart();
            expect(cart.clearError).not.toBe("");
            cart.clearing = true;
            auth.logout();
            await flushPromises();
            expect(cart.clearError).toBe("");
            expect(cart.clearing).toBe(false);
            expect(cart.cart).toBeNull();
        });
    });

    describe("checkout", () => {
        const checkoutUrl = "POST /orders/checkout";
        const clearUrl = "PUT /cart/clear-cart";
        const emptied = { "GET /cart/get-cart": { status: 200, data: cartEmptyList200 } };
        const count = (url) => calls.filter((c) => c === url).length;

        it("201 then clear 200 sends exactly POST, PUT, GET and ends with an empty cart", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            const before = JSON.parse(JSON.stringify(cart.cart));
            calls.length = 0;
            serve({
                [checkoutUrl]: { status: 201, data: checkedOut201 },
                [clearUrl]: { status: 200, data: cleared200 },
                ...emptied,
            });
            const result = await cart.checkout();
            expect(calls).toEqual([checkoutUrl, clearUrl, "GET /cart/get-cart"]);
            expect(result.ok).toBe(true);
            expect(result.order).toEqual({
                cartItems: before.cartItems,
                totalPrice: before.totalPrice,
            });
            expect(cart.count).toBe(0);
            expect(cart.checkingOut).toBe(false);
            expect(cart.checkoutError).toBe("");
        });

        it("a second checkout while the first runs sends no second POST", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            let release;
            const inner = fakeAdapter(
                {
                    [checkoutUrl]: { status: 201, data: checkedOut201 },
                    [clearUrl]: { status: 200, data: cleared200 },
                    ...emptied,
                },
                calls,
            );
            api.defaults.adapter = async (config) => {
                if (config.method === "post") await new Promise((r) => (release = r));
                return inner(config);
            };
            const first = cart.checkout();
            await flushPromises();
            expect(cart.checkingOut).toBe(true);
            expect(await cart.checkout()).toEqual({ ok: false });
            release();
            expect((await first).ok).toBe(true);
            expect(count(checkoutUrl)).toBe(1);
            expect(count(clearUrl)).toBe(1);
        });

        it("a failing clear (500) still returns ok, reloads the cart and sends one POST", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            serve({
                [checkoutUrl]: { status: 201, data: checkedOut201 },
                [clearUrl]: { status: 500, data: serverError },
                ...getOk,
            });
            const result = await cart.checkout();
            expect(result.ok).toBe(true);
            expect(calls).toEqual([checkoutUrl, clearUrl, "GET /cart/get-cart"]);
            expect(cart.cart).toEqual(cartWithItems200.cart);
            expect(cart.checkoutError).toBe("");
        });

        it("a clear that answers 404 is fine: count 0", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({
                [checkoutUrl]: { status: 201, data: checkedOut201 },
                [clearUrl]: { status: 404, data: noItemsInCart404 },
                "GET /cart/get-cart": { status: 404, data: cartNotFound404 },
            });
            expect((await cart.checkout()).ok).toBe(true);
            expect(cart.count).toBe(0);
        });

        it.each([
            ["No Items to Checkout.", noItemsToCheckout404],
            ["Cart not found.", cartNotFoundOnClear404],
        ])("404 %s: false, the message, no clear, the cart is reloaded", async (text, data) => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            serve({ [checkoutUrl]: { status: 404, data }, ...emptied });
            expect(await cart.checkout()).toEqual({ ok: false, status: 404 });
            expect(cart.checkoutError).toBe(text);
            expect(calls).toEqual([checkoutUrl, "GET /cart/get-cart"]);
            expect(cart.count).toBe(0);
            expect(cart.checkingOut).toBe(false);
        });

        it("a 500 keeps the old cart, sends no clear and no reload", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            serve({ [checkoutUrl]: { status: 500, data: serverError } });
            expect(await cart.checkout()).toEqual({ ok: false, status: 500 });
            expect(calls).toEqual([checkoutUrl]);
            expect(cart.checkoutError).toBe(serverError.error.message);
            expect(cart.cart).toEqual(cartWithItems200.cart);
        });

        it("the next attempt clears the old error", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            serve({ [checkoutUrl]: { status: 500, data: serverError } });
            await cart.checkout();
            serve({
                [checkoutUrl]: { status: 201, data: checkedOut201 },
                [clearUrl]: { status: 200, data: cleared200 },
                ...emptied,
            });
            await cart.checkout();
            expect(cart.checkoutError).toBe("");
        });

        it("an empty cart sends no request", async () => {
            serve({ "GET /cart/get-cart": { status: 404, data: cartNotFound404 } });
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            expect(await cart.checkout()).toEqual({ ok: false });
            expect(calls).toEqual([]);
        });

        it("setQuantity, remove and emptyCart are refused while checking out", async () => {
            serve(getOk);
            const { cart } = await signIn(shopperDetails);
            calls.length = 0;
            cart.checkingOut = true;
            expect(await cart.setQuantity(product._id, 3)).toBe(false);
            expect(await cart.remove(product._id)).toBe(false);
            expect(await cart.emptyCart()).toBe(false);
            expect(calls).toEqual([]);
        });

        it("logout resets checkingOut and checkoutError", async () => {
            serve(getOk);
            const { auth, cart } = await signIn(shopperDetails);
            serve({ [checkoutUrl]: { status: 500, data: serverError } });
            await cart.checkout();
            expect(cart.checkoutError).not.toBe("");
            cart.checkingOut = true;
            auth.logout();
            await flushPromises();
            expect(cart.checkoutError).toBe("");
            expect(cart.checkingOut).toBe(false);
        });
    });
});

describe("cart store supply (ECA-30)", () => {
    it("quantityOf is the quantity of that line, 0 when it is not in the cart", async () => {
        serve({ "GET /cart/get-cart": { status: 200, data: cartAtCap200 } });
        const { cart } = await signIn(shopperDetails);
        expect(cart.quantityOf(product._id)).toBe(5);
        expect(cart.quantityOf("6650a1b2c3d4e5f6071829ff")).toBe(0);
    });

    it("quantityOf is 0 for an empty cart (404)", async () => {
        serve({ "GET /cart/get-cart": { status: 404, data: cartNotFound404 } });
        const { cart } = await signIn(shopperDetails);
        expect(cart.quantityOf(product._id)).toBe(0);
    });

    it("a checkout 400 returns status 400, shows the server message and keeps the cart", async () => {
        serve(getOk);
        const { cart } = await signIn(shopperDetails);
        calls.length = 0;
        serve({ "POST /orders/checkout": { status: 400, data: unavailableItems400 } });
        expect(await cart.checkout()).toEqual({ ok: false, status: 400 });
        expect(cart.checkoutError).toBe("Remove unavailable items to check out.");
        expect(calls).toEqual(["POST /orders/checkout"]);
        expect(cart.cart).toEqual(cartWithItems200.cart);
        expect(cart.checkingOut).toBe(false);
    });

    it.each([
        [limitedSupply400, "Limited supply: max 5"],
        [productNotAvailable400, "Product is not available"],
    ])("an add the server refuses (400) throws and keeps the cart: %#", async (data, text) => {
        serve(getOk);
        const { cart } = await signIn(shopperDetails);
        serve({ "POST /cart/add-to-cart": { status: 400, data } });
        await expect(cart.add(product, 4)).rejects.toMatchObject({ response: { status: 400 } });
        expect(cart.cart).toEqual(cartWithItems200.cart);
        expect(cart.count).toBe(3);
        expect(data.message).toBe(text);
    });

    it("an update above 5 (400) puts the server message under that line and keeps the cart", async () => {
        serve(getOk);
        const { cart } = await signIn(shopperDetails);
        serve({ "PATCH /cart/update-cart-quantity": { status: 400, data: limitedSupply400 } });
        expect(await cart.setQuantity(product._id, 6)).toBe(false);
        expect(cart.rowErrors[product._id]).toBe("Limited supply: max 5");
        expect(cart.cart).toEqual(cartWithItems200.cart);
        expect(cart.updating).toBe("");
    });
});
