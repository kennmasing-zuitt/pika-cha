import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import { activeProducts, archivedProduct, serverError } from "../../mocks/products.js";
import HomePage from "./pages/HomePage.vue";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

const serve = (status, data) => {
    api.defaults.adapter = fakeAdapter({ "GET /products/active": { status, data } });
};

async function mountHome() {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: HomePage },
            { path: "/products/:productId", name: "Product", component: { template: "<i/>" } },
        ],
    });
    router.push("/");
    await router.isReady();
    return mount(HomePage, { global: { plugins: [router] } });
}

describe("HomePage", () => {
    it("shows one card per active product with name, description and price", async () => {
        serve(200, activeProducts);
        const wrapper = await mountHome();
        await flushPromises();
        const cards = wrapper.findAll(".cm-product-card");
        expect(cards).toHaveLength(activeProducts.length);
        cards.forEach((card, i) => {
            expect(card.find(".cm-product-name").text()).toBe(activeProducts[i].name);
            expect(card.find(".cm-product-description").text()).toBe(activeProducts[i].description);
        });
        expect(cards[0].find(".cm-product-price").text()).toBe("$1,800.00");
        expect(cards[1].find(".cm-product-price").text()).toBe("$1,200.00");
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("false");
    });

    it("links each card to /products/<_id>", async () => {
        serve(200, activeProducts);
        const wrapper = await mountHome();
        await flushPromises();
        expect(wrapper.findAll(".cm-product-card").map((c) => c.attributes("href"))).toEqual(
            activeProducts.map((p) => `/products/${p._id}`),
        );
    });

    it("drops an archived product that comes back in the response", async () => {
        serve(200, [...activeProducts, archivedProduct]);
        const wrapper = await mountHome();
        await flushPromises();
        const names = wrapper.findAll(".cm-product-name").map((n) => n.text());
        expect(names).toEqual(activeProducts.map((p) => p.name));
        expect(wrapper.text()).not.toContain(archivedProduct.name);
    });

    it("shows the MATCHA word as the h1 with the approved tagline under it", async () => {
        serve(200, activeProducts);
        const wrapper = await mountHome();
        await flushPromises();
        expect(wrapper.find("h1").text()).toBe("MATCHA");
        const tagline = wrapper.find(".cm-hero-copy h1 + p");
        expect(tagline.text()).toBe("Stone-ground, one bowl at a time.");
    });

    it("is busy while the request is pending", async () => {
        api.defaults.adapter = pendingAdapter();
        const wrapper = await mountHome();
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("true");
    });

    it("shows the server message and no grid on a 500", async () => {
        serve(500, serverError);
        const wrapper = await mountHome();
        await flushPromises();
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find(".cm-product-grid").exists()).toBe(false);
    });

    it("shows no grid and no extra copy when there are no products", async () => {
        serve(200, []);
        const wrapper = await mountHome();
        await flushPromises();
        expect(wrapper.find(".cm-product-grid").exists()).toBe(false);
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });
});
