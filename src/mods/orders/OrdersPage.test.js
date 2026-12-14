import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import { myOrders200, myOrders404 } from "../../mocks/orders.js";
import { activeProducts, notFoundError, serverError } from "../../mocks/products.js";
import OrdersPage from "./pages/OrdersPage.vue";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

const [uji, kyoto] = activeProducts;
const productRoutes = {
    [`GET /products/${uji._id}`]: { status: 200, data: uji },
    [`GET /products/${kyoto._id}`]: { status: 200, data: kyoto },
};

async function mountOrders(routes, calls = []) {
    api.defaults.adapter = routes ? fakeAdapter(routes, calls) : pendingAdapter();
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: { template: "<i/>" } },
            { path: "/orders", name: "Orders", component: OrdersPage },
        ],
    });
    router.push("/orders");
    await router.isReady();
    const wrapper = mount(OrdersPage, { global: { plugins: [router] } });
    await flushPromises();
    return wrapper;
}

const withOrders = {
    "GET /orders/my-orders": { status: 200, data: myOrders200 },
    ...productRoutes,
};

describe("OrdersPage", () => {
    it("lists the orders newest first with date, name × quantity lines and the total", async () => {
        const wrapper = await mountOrders(withOrders);
        expect(wrapper.find("h1").text()).toBe("Order history");
        const cards = wrapper.findAll(".cm-order");
        expect(cards.map((c) => c.find(".cm-order-date").text())).toEqual([
            "14 Dec 2026",
            "12 Dec 2026",
        ]);
        expect(cards[0].findAll(".cm-order-items li").map((li) => li.text())).toEqual([
            "Ceremonial Uji 30g × 2",
            "Premium Kyoto 100g × 1",
        ]);
        expect(cards[0].find(".cm-order-amount").text()).toBe("$4,800.00");
        expect(cards[1].find(".cm-order-amount").text()).toBe("$1,800.00");
        expect(cards[0].find(".label").text()).toBe("Total");
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("false");
    });

    it("asks for each distinct product once", async () => {
        const calls = [];
        await mountOrders(withOrders, calls);
        expect(calls.filter((c) => c.startsWith("GET /products/"))).toHaveLength(2);
        expect(calls.filter((c) => c === "GET /orders/my-orders")).toHaveLength(1);
    });

    it("shows `No orders yet.` and a KEEP SHOPPING link to / on a 404", async () => {
        const wrapper = await mountOrders({
            "GET /orders/my-orders": { status: 404, data: myOrders404 },
        });
        expect(wrapper.find(".cm-empty").text()).toBe("No orders yet.");
        const link = wrapper.find("a.btn-primary");
        expect(link.text()).toBe("Keep shopping");
        expect(link.attributes("href")).toBe("/");
        expect(wrapper.find(".cm-order").exists()).toBe(false);
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });

    it("reads `Couldn't load this item × n` for a product that failed, keeping the others", async () => {
        const wrapper = await mountOrders({
            ...withOrders,
            [`GET /products/${kyoto._id}`]: { status: 404, data: notFoundError },
        });
        const lines = wrapper.findAll(".cm-order")[0].findAll(".cm-order-items li");
        expect(lines.map((li) => li.text())).toEqual([
            "Ceremonial Uji 30g × 2",
            "Couldn't load this item × 1",
        ]);
    });

    it("shows the server message on a 500 and no list or empty state", async () => {
        const wrapper = await mountOrders({
            "GET /orders/my-orders": { status: 500, data: serverError },
        });
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find(".cm-order").exists()).toBe(false);
        expect(wrapper.find(".cm-empty").exists()).toBe(false);
    });

    it("is busy while the request is pending and shows no empty state yet", async () => {
        const wrapper = await mountOrders(null);
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("true");
        expect(wrapper.find(".cm-empty").exists()).toBe(false);
    });
});
