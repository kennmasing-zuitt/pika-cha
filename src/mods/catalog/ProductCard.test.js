import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { activeProducts } from "../../mocks/products.js";
import ProductCard from "./components/ProductCard.vue";

async function card(product) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/products/:productId", name: "Product", component: { template: "<i/>" } },
        ],
    });
    router.push("/");
    await router.isReady();
    return mount(ProductCard, { props: { product }, global: { plugins: [router] } });
}

describe("ProductCard", () => {
    it("is one link to the product's own page", async () => {
        const [first] = activeProducts;
        const wrapper = await card(first);
        expect(wrapper.element.tagName).toBe("A");
        expect(wrapper.attributes("href")).toBe(`/products/${first._id}`);
    });

    it("shows name, description and the price in USD", async () => {
        const [first] = activeProducts;
        const wrapper = await card(first);
        expect(wrapper.find(".cm-product-name").text()).toBe(first.name);
        expect(wrapper.find(".cm-product-description").text()).toBe(first.description);
        expect(wrapper.find(".cm-product-price").text()).toBe("$1,800.00");
    });
});
