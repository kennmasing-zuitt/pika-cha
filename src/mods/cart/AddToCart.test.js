import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import {
    addedCart201,
    cartAtCap200,
    cartNotFound404,
    cartWithItems200,
    limitedSupply400,
    productNotAvailable400,
    quantityInvalid400,
} from "../../mocks/cart.js";
import { activeProducts } from "../../mocks/products.js";
import { shopperDetails } from "../../mocks/users.js";
import { useAuthStore } from "../auth/auth.store.js";
import AddToCart from "./components/AddToCart.vue";

const original = api.defaults.adapter;
const [product] = activeProducts;

let posts;
let pending;
beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    posts = [];
    pending = null;
});
afterEach(() => {
    api.defaults.adapter = original;
});

// `answer` is the POST answer; with `hold` the POST waits until release() is called.
function serve({ status = 201, data = addedCart201, hold = false } = {}) {
    api.defaults.adapter = async (config) => {
        const respond = (code, body) => {
            const response = { status: code, data: body, headers: {}, config };
            if (code < 300) return response;
            const error = new Error(`status ${code}`);
            error.response = response;
            throw error;
        };
        if (config.method === "post") {
            posts.push(JSON.parse(config.data));
            if (hold) await new Promise((resolve) => (pending = resolve));
            return respond(status, data);
        }
        return respond(404, cartNotFound404);
    };
}

async function open() {
    useAuthStore().user = shopperDetails;
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", component: { template: "<i/>" } },
            { path: "/cart", name: "Cart", component: { template: "<i/>" } },
        ],
    });
    router.push("/");
    await router.isReady();
    const wrapper = mount(AddToCart, { props: { product }, global: { plugins: [router] } });
    await flushPromises();
    return wrapper;
}

const addButton = (wrapper) => wrapper.findAll("button").find((b) => b.text() === "Add to cart");
const plus = (wrapper) => wrapper.find("button[aria-label='Increase quantity']");

describe("AddToCart", () => {
    it("sends an integer quantity and subtotal = quantity x price", async () => {
        serve();
        const wrapper = await open();
        await plus(wrapper).trigger("click");
        await addButton(wrapper).trigger("click");
        await flushPromises();
        expect(posts).toEqual([{ productId: product._id, quantity: 2, subtotal: 3600 }]);
        expect(Number.isInteger(posts[0].quantity)).toBe(true);
        expect(typeof posts[0].subtotal).toBe("number");
    });

    it("shows the banner and a VIEW CART link to /cart only after a 201", async () => {
        serve();
        const wrapper = await open();
        expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
        expect(wrapper.findAll("a").some((a) => a.text() === "View cart")).toBe(false);
        await plus(wrapper).trigger("click");
        await addButton(wrapper).trigger("click");
        await flushPromises();
        expect(wrapper.find(".cm-alert-success[role=status]").text()).toBe(
            `Added 2 × ${product.name} to your cart.`,
        );
        const view = wrapper.findAll("a").find((a) => a.text() === "View cart");
        expect(view.attributes("href")).toBe("/cart");
        expect(view.classes()).toContain("btn-secondary");
        // the stepper keeps its value
        expect(wrapper.find(".cm-qty-value").text()).toBe("2");
    });

    it("shows the server's message on a 400 and keeps the old state", async () => {
        serve({ status: 400, data: quantityInvalid400 });
        const wrapper = await open();
        await addButton(wrapper).trigger("click");
        await flushPromises();
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe(
            "Quantity must be a positive integer",
        );
        expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
        expect(wrapper.findAll("a").some((a) => a.text() === "View cart")).toBe(false);
        expect(addButton(wrapper).attributes("disabled")).toBeUndefined();
    });

    it("sends one request on a double click and is disabled while it runs", async () => {
        serve({ hold: true });
        const wrapper = await open();
        await addButton(wrapper).trigger("click");
        await addButton(wrapper).trigger("click");
        expect(posts).toHaveLength(1);
        expect(addButton(wrapper).attributes("disabled")).toBeDefined();
        expect(plus(wrapper).attributes("disabled")).toBeDefined();
        pending();
        await flushPromises();
        expect(addButton(wrapper).attributes("disabled")).toBeUndefined();
        expect(wrapper.find(".cm-alert-success").exists()).toBe(true);
    });
});

// A cart already holding `quantity` of the product (cartWithItems200 has 2, cartAtCap200 has 5).
function serveCart(data, post = { status: 201, data: addedCart201 }) {
    api.defaults.adapter = async (config) => {
        const respond = (code, body) => {
            const response = { status: code, data: body, headers: {}, config };
            if (code < 300) return response;
            const error = new Error(`status ${code}`);
            error.response = response;
            throw error;
        };
        if (config.method === "post") {
            posts.push(JSON.parse(config.data));
            return respond(post.status, post.data);
        }
        return respond(200, data);
    };
}

describe("AddToCart cap (ECA-30)", () => {
    it("with 2 in the cart the stepper allows 3 more, then + is disabled with the cap line", async () => {
        serveCart(cartWithItems200);
        const wrapper = await open();
        expect(wrapper.find(".cm-limit").exists()).toBe(false);
        await plus(wrapper).trigger("click");
        await plus(wrapper).trigger("click");
        expect(wrapper.find(".cm-qty-value").text()).toBe("3");
        expect(plus(wrapper).attributes("disabled")).toBeDefined();
        expect(wrapper.find(".cm-limit").text()).toBe("Limited supply: max 5");
        await plus(wrapper).trigger("click");
        expect(wrapper.find(".cm-qty-value").text()).toBe("3");
    });

    it("with an empty cart the stepper allows up to 5", async () => {
        serve();
        const wrapper = await open();
        for (let i = 0; i < 6; i++) await plus(wrapper).trigger("click");
        expect(wrapper.find(".cm-qty-value").text()).toBe("5");
        expect(plus(wrapper).attributes("disabled")).toBeDefined();
    });

    it("with 5 in the cart + and Add to cart are disabled, the line shows and nothing is sent", async () => {
        serveCart(cartAtCap200);
        const wrapper = await open();
        expect(plus(wrapper).attributes("disabled")).toBeDefined();
        expect(
            wrapper.find("button[aria-label='Decrease quantity']").attributes("disabled"),
        ).toBeDefined();
        expect(addButton(wrapper).attributes("disabled")).toBeDefined();
        expect(wrapper.find(".cm-qty-value").text()).toBe("0");
        expect(wrapper.find(".cm-limit").text()).toBe("Limited supply: max 5");
        await addButton(wrapper).trigger("click");
        expect(posts).toEqual([]);
    });

    it("another product's line does not count against this one", async () => {
        serveCart({
            cart: {
                cartItems: [{ productId: "6650a1b2c3d4e5f6071829ff", quantity: 5, subtotal: 1 }],
                totalPrice: 1,
            },
        });
        const wrapper = await open();
        expect(plus(wrapper).attributes("disabled")).toBeUndefined();
        expect(addButton(wrapper).attributes("disabled")).toBeUndefined();
    });

    it.each([
        [limitedSupply400, "Limited supply: max 5"],
        [productNotAvailable400, "Product is not available"],
    ])(
        "a 400 shows the server message, no banner, and keeps the quantity: %#",
        async (data, text) => {
            serve({ status: 400, data });
            const wrapper = await open();
            await plus(wrapper).trigger("click");
            await addButton(wrapper).trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-error[role=alert]").text()).toBe(text);
            expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
            expect(wrapper.find(".cm-qty-value").text()).toBe("2");
            expect(posts).toHaveLength(1);
        },
    );
});
