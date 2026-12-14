import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import { allOrders200, noOrders200 } from "../../mocks/orders.js";
import { allProducts, forbidden403, serverError } from "../../mocks/products.js";
import OrdersView from "./components/OrdersView.vue";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

async function open(orders, products = { status: 200, data: allProducts }) {
    const calls = [];
    api.defaults.adapter = fakeAdapter(
        { "GET /orders/all-orders": orders, "GET /products/all": products },
        calls,
    );
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: { template: "<i/>" } },
            { path: "/dashboard", name: "Dashboard", component: { template: "<i/>" } },
        ],
    });
    router.push("/dashboard");
    await router.isReady();
    const wrapper = mount(OrdersView, { global: { plugins: [router] } });
    await flushPromises();
    return { wrapper, router, calls };
}

const ok = { status: 200, data: allOrders200 };

describe("OrdersView", () => {
    it("loads orders and products once each", async () => {
        const { calls } = await open(ok);
        expect(calls.toSorted()).toEqual(["GET /orders/all-orders", "GET /products/all"]);
    });

    it("shows one card per e-mail, newest owner first, with the name under it", async () => {
        const { wrapper } = await open(ok);
        const cards = wrapper.findAll(".cm-order-group");
        expect(cards.map((c) => c.find(".cm-order-email").text())).toEqual([
            "alex@example.com",
            "ada@example.com",
            "Unknown user",
        ]);
        expect(cards[0].find(".cm-order-name").text()).toBe("Alex Rivera");
        expect(cards[1].find(".cm-order-name").text()).toBe("Ada Lovelace");
        expect(cards[2].find(".cm-order-name").exists()).toBe(false);
    });

    it("lists each order with its date, <name> × <n> lines and TOTAL, newest first", async () => {
        const { wrapper } = await open(ok);
        const ada = wrapper.findAll(".cm-order-group")[1];
        const orders = ada.findAll(".cm-order");
        expect(orders.map((o) => o.find(".cm-order-date").text())).toEqual([
            "13 Dec 2026",
            "12 Dec 2026",
        ]);
        expect(orders[0].findAll("li").map((li) => li.text())).toEqual([
            "Ceremonial Uji 30g × 2",
            "Premium Kyoto 100g × 1",
        ]);
        expect(orders[0].find(".label").text()).toBe("Total");
        expect(orders[0].find(".cm-order-amount").text()).toBe("$4,800.00");
        expect(orders[1].find(".cm-order-amount").text()).toBe("$1,800.00");
    });

    it("shows the approved line for a product it cannot find", async () => {
        const { wrapper } = await open(ok, { status: 200, data: [] });
        expect(wrapper.find(".cm-order li").text()).toBe("Couldn't load this item × 3");
    });

    it("has headings in order: card h2, order h3, and no h1 (the page owns that)", async () => {
        const { wrapper } = await open(ok);
        expect(wrapper.find("h1").exists()).toBe(false);
        expect(wrapper.findAll("h2")).toHaveLength(3);
        expect(wrapper.findAll("h3")).toHaveLength(4);
    });

    it("shows the empty line when there are no orders", async () => {
        const { wrapper } = await open({ status: 200, data: noOrders200 });
        expect(wrapper.find(".cm-empty").text()).toBe("No orders yet.");
    });

    it("shows the server text on an error", async () => {
        const { wrapper } = await open({ status: 500, data: serverError });
        expect(wrapper.find("[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find(".cm-empty").exists()).toBe(false);
    });

    it("sends a 403 to Home", async () => {
        const { router } = await open({ status: 403, data: forbidden403 });
        expect(router.currentRoute.value.name).toBe("Home");
    });
});
