import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import {
    cartEmptyList200,
    cartNotFound404,
    cartWithItems200,
    cartWithMissingProduct200,
} from "../../mocks/cart.js";
import { fakeAdapter } from "../../mocks/http.js";
import { activeProducts, notFoundError, serverError } from "../../mocks/products.js";
import { shopperDetails } from "../../mocks/users.js";
import { useAuthStore } from "../auth/auth.store.js";
import TinImage from "../catalog/components/TinImage.vue";
import CartPage from "./pages/CartPage.vue";

const original = api.defaults.adapter;
const [first, second] = activeProducts;

beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
});
afterEach(() => {
    api.defaults.adapter = original;
});

const cartOk = (data) => ({ "GET /cart/get-cart": { status: 200, data } });
const products = {
    [`GET /products/${first._id}`]: { status: 200, data: first },
    [`GET /products/${second._id}`]: { status: 200, data: second },
};

async function open(routes) {
    const calls = [];
    api.defaults.adapter = fakeAdapter(routes, calls);
    useAuthStore().user = shopperDetails;
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: { template: "<i/>" } },
            { path: "/cart", name: "Cart", component: CartPage },
        ],
    });
    router.push("/cart");
    await router.isReady();
    const wrapper = mount(CartPage, { global: { plugins: [router] } });
    await flushPromises();
    return { wrapper, calls };
}

describe("CartPage", () => {
    it("shows one row per line with name, price each, quantity and the server subtotal", async () => {
        const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
        const rows = wrapper.findAll(".cm-cart-row");
        expect(rows).toHaveLength(2);
        expect(rows[0].find(".cm-cart-name").text()).toBe(first.name);
        expect(rows[0].find(".cm-cart-each").text()).toBe("$1,800.00 each");
        expect(rows[0].find(".cm-qty-value").text()).toBe("2");
        expect(rows[0].find(".cm-cart-subtotal").text()).toBe("$3,600.00");
        expect(rows[1].find(".cm-cart-name").text()).toBe(second.name);
        expect(rows[1].find(".cm-cart-each").text()).toBe("$1,200.00 each");
        expect(rows[1].find(".cm-qty-value").text()).toBe("1");
        expect(rows[1].find(".cm-cart-subtotal").text()).toBe("$1,200.00");
    });

    it("gives each tin its product's name", async () => {
        const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
        const names = wrapper.findAllComponents(TinImage).map((t) => t.props("name"));
        expect(names).toEqual([first.name, second.name]);
    });

    it("has the heading, a Keep shopping link to / and the order summary with Items", async () => {
        const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
        expect(wrapper.find("h1").text()).toBe("Your cart");
        const keep = wrapper.findAll("a").find((a) => /keep shopping/i.test(a.text()));
        expect(keep.attributes("href")).toBe("/");
        const summary = wrapper.find(".cm-cart-summary");
        expect(summary.find(".cm-cart-summary-title").text()).toBe("Order summary");
        expect(summary.text()).toMatch(/Items\s*3/);
    });

    it("asks for each product once, not once per render", async () => {
        const { wrapper, calls } = await open({ ...cartOk(cartWithItems200), ...products });
        await wrapper.vm.$forceUpdate();
        await flushPromises();
        expect(calls.filter((c) => c.startsWith("GET /products/")).sort()).toEqual(
            [`GET /products/${first._id}`, `GET /products/${second._id}`].sort(),
        );
    });

    it("shows the two empty lines and Keep shopping on 404, with no summary and no alert", async () => {
        const { wrapper } = await open({
            "GET /cart/get-cart": { status: 404, data: cartNotFound404 },
        });
        expect(wrapper.find(".cm-cart-empty-title").text()).toBe("Nothing in the bowl yet");
        expect(wrapper.find(".cm-cart-empty-text").text()).toBe("Your cart is empty.");
        const link = wrapper.find(".cm-cart-empty a");
        expect(link.text()).toBe("Keep shopping");
        expect(link.attributes("href")).toBe("/");
        expect(wrapper.find(".cm-cart-summary").exists()).toBe(false);
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
        expect(wrapper.findAll("a")).toHaveLength(1);
    });

    it("shows the same empty state for an empty list", async () => {
        const { wrapper } = await open(cartOk(cartEmptyList200));
        expect(wrapper.find(".cm-cart-empty").exists()).toBe(true);
        expect(wrapper.find(".cm-cart-summary").exists()).toBe(false);
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });

    it("marks a row Unavailable when its product call fails; the other rows are unaffected", async () => {
        const { wrapper } = await open({
            ...cartOk(cartWithMissingProduct200),
            ...products,
            "GET /products/6650a1b2c3d4e5f6071829ff": { status: 404, data: notFoundError },
        });
        const rows = wrapper.findAll(".cm-cart-row");
        expect(rows).toHaveLength(3);
        expect(rows[0].find(".cm-cart-name").text()).toBe(first.name);
        expect(rows[2].find(".cm-cart-name").text()).toBe("Unavailable");
        expect(rows[2].find(".cm-cart-each").exists()).toBe(false);
        expect(rows[2].find(".cm-qty-value").text()).toBe("4");
        expect(rows[2].find(".cm-cart-subtotal").text()).toBe("$400.00");
        expect(wrapper.find(".cm-cart-summary").text()).toMatch(/Items\s*7/);
    });

    it("shows the server message, not the empty state, when get-cart fails", async () => {
        const { wrapper } = await open({
            "GET /cart/get-cart": { status: 500, data: serverError },
        });
        expect(wrapper.find("[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find(".cm-cart-empty").exists()).toBe(false);
        expect(wrapper.find(".cm-cart-row").exists()).toBe(false);
    });
});
