import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { activeProducts, archivedProduct, featuredProducts } from "../../mocks/products.js";
import FeaturedSection from "./components/FeaturedSection.vue";

async function mountSection(products) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", component: { template: "<i/>" } },
            { path: "/products/:productId", name: "Product", component: { template: "<i/>" } },
        ],
    });
    router.push("/");
    await router.isReady();
    return mount(FeaturedSection, { props: { products }, global: { plugins: [router] } });
}

describe("FeaturedSection", () => {
    it("shows FEATURED and the 3 newest products, newest first, as product cards", async () => {
        const wrapper = await mountSection(featuredProducts);
        expect(wrapper.find("h2").text()).toBe("Featured");
        const cards = wrapper.findAll(".cm-product-card");
        expect(cards.map((c) => c.find(".cm-product-name").text())).toEqual([
            "Newest",
            "Second",
            "Third",
        ]);
        expect(cards[0].attributes("href")).toBe(`/products/${featuredProducts[2]._id}`);
        expect(wrapper.findAll(".cm-featured-grid > *")).toHaveLength(3);
    });

    it("skips inactive products and shows fewer cards when fewer are active", async () => {
        const wrapper = await mountSection([...activeProducts, archivedProduct]);
        expect(wrapper.findAll(".cm-product-card")).toHaveLength(2);
        expect(wrapper.text()).not.toContain(archivedProduct.name);
    });

    it("is hidden with no products", async () => {
        const wrapper = await mountSection([]);
        expect(wrapper.find(".cm-featured").exists()).toBe(false);
        expect(wrapper.find("h2").exists()).toBe(false);
    });
});
