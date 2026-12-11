import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { addedCart201, cartNotFound404, quantityInvalid400 } from "../../mocks/cart.js";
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
