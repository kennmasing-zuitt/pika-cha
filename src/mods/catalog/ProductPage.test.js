import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import { activeProducts, invalidIdError, notFoundError, oneProduct } from "../../mocks/products.js";
import { adminDetails, shopperDetails } from "../../mocks/users.js";
import { useAuthStore } from "../auth/auth.store.js";
import ProductPage from "./pages/ProductPage.vue";

const original = api.defaults.adapter;
beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
});
afterEach(() => {
    api.defaults.adapter = original;
});

const MESSAGE = "You need an account to add to cart.";

// `details` makes a signed-in user (the router guard does this in the app).
async function open(path, routes, { details } = {}) {
    api.defaults.adapter = fakeAdapter(routes);
    const auth = useAuthStore();
    if (details) auth.user = details;
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: { template: "<i/>" } },
            { path: "/login", name: "Login", component: { template: "<i/>" } },
            { path: "/products/:productId", name: "Product", component: ProductPage },
        ],
    });
    router.push(path);
    await router.isReady();
    const wrapper = mount(ProductPage, { global: { plugins: [router] } });
    await flushPromises();
    return { wrapper, router };
}

const found = (product) => ({ [`GET /products/${product._id}`]: { status: 200, data: product } });

describe("ProductPage", () => {
    it("shows the product's name, description and price", async () => {
        const { wrapper } = await open(`/products/${oneProduct._id}`, found(oneProduct));
        expect(wrapper.find("h1").text()).toBe(oneProduct.name);
        expect(wrapper.find(".cm-product-description").text()).toBe(oneProduct.description);
        expect(wrapper.find(".cm-product-price").text()).toBe("$1,800.00");
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("false");
    });

    it("tells a guest to log in, with one Log in link and no Add to cart", async () => {
        const { wrapper } = await open(`/products/${oneProduct._id}`, found(oneProduct));
        expect(wrapper.text()).toContain(MESSAGE);
        const login = wrapper.findAll("a").find((a) => a.text() === "Log in");
        expect(login.attributes("href")).toBe("/login");
        expect(wrapper.text()).not.toMatch(/add to cart(?!\.)/i);
        expect(wrapper.find("button").exists()).toBe(false);
    });

    it.each([
        ["shopper", shopperDetails],
        ["admin", adminDetails],
    ])("shows a %s neither the message nor a Log in link", async (_role, details) => {
        const { wrapper } = await open(`/products/${oneProduct._id}`, found(oneProduct), {
            details,
        });
        expect(wrapper.text()).not.toContain(MESSAGE);
        expect(wrapper.findAll("a").some((a) => a.text() === "Log in")).toBe(false);
        expect(wrapper.find("button").exists()).toBe(false);
    });

    it("links Back to shop to /", async () => {
        const { wrapper } = await open(`/products/${oneProduct._id}`, found(oneProduct));
        const back = wrapper.findAll("a").find((a) => a.text().includes("Back to shop"));
        expect(back.attributes("href")).toBe("/");
    });

    it("shows the server's text on a 404", async () => {
        const { wrapper } = await open("/products/000000000000000000000000", {
            "GET /products/000000000000000000000000": { status: 404, data: notFoundError },
        });
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Product not found");
        expect(wrapper.find("h1").exists()).toBe(false);
    });

    it("shows the server's text on a 400", async () => {
        const { wrapper } = await open("/products/nope", {
            "GET /products/nope": { status: 400, data: invalidIdError },
        });
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Invalid product ID");
    });

    it("is busy while the request is pending", async () => {
        api.defaults.adapter = pendingAdapter();
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: "/", name: "Home", component: { template: "<i/>" } },
                { path: "/login", name: "Login", component: { template: "<i/>" } },
                { path: "/products/:productId", name: "Product", component: ProductPage },
            ],
        });
        router.push(`/products/${oneProduct._id}`);
        await router.isReady();
        const wrapper = mount(ProductPage, { global: { plugins: [router] } });
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("true");
    });

    it("fetches again when the id in the URL changes", async () => {
        const [first, second] = activeProducts;
        const { wrapper, router } = await open(`/products/${first._id}`, {
            ...found(first),
            ...found(second),
        });
        expect(wrapper.find("h1").text()).toBe(first.name);
        await router.push(`/products/${second._id}`);
        await flushPromises();
        expect(wrapper.find("h1").text()).toBe(second.name);
    });
});
