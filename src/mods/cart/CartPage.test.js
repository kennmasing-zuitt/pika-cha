import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import {
    cartEmptyList200,
    cartFloatTotal200,
    cartNotFoundOnClear404,
    checkedOut201,
    noItemsToCheckout404,
    cartWithCents200,
    centsProducts,
    centsUpdatedUp200,
    cartNotFound404,
    cartWithItems200,
    cleared200,
    noItemsInCart404,
    cartWithMissingProduct200,
    cartAtCap200,
    cartWithLine200,
    limitedSupply400,
    unavailableItems400,
    itemNotFound404,
    quantityUpdatedDown200,
    quantityUpdatedUp200,
    removedFirst200,
    removedLast200,
} from "../../mocks/cart.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    activeProducts,
    archivedProduct,
    discontinuedProduct,
    notFoundError,
    outOfStockProduct,
    serverError,
} from "../../mocks/products.js";
import { shopperDetails } from "../../mocks/users.js";
import { useAuthStore } from "../auth/auth.store.js";
import TinImage from "../catalog/components/TinImage.vue";
import { useCartStore } from "./cart.store.js";
import CartPage from "./pages/CartPage.vue";

const original = api.defaults.adapter;
const [first, second] = activeProducts;

beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
});
afterEach(() => {
    api.defaults.adapter = original;
    document.body.innerHTML = "";
    document.body.style.overflow = "";
});

const cartOk = (data) => ({ "GET /cart/get-cart": { status: 200, data } });
const products = {
    [`GET /products/${first._id}`]: { status: 200, data: first },
    [`GET /products/${second._id}`]: { status: 200, data: second },
};

// With `hold`, a PATCH (or PUT; `holdMethods` changes which) waits until release() is called; the other routes answer at once.
async function open(routes, { hold = false, holdMethods = ["patch", "put"] } = {}) {
    const calls = [];
    const bodies = [];
    const inner = fakeAdapter(routes, calls);
    let release = () => {};
    api.defaults.adapter = async (config) => {
        if (holdMethods.includes(config.method)) {
            bodies.push(config.data ? JSON.parse(config.data) : null);
            if (hold) await new Promise((resolve) => (release = resolve));
        }
        return inner(config);
    };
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
    const wrapper = mount(CartPage, { global: { plugins: [router] }, attachTo: document.body });
    await flushPromises();
    return { wrapper, calls, bodies, release: () => release() };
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

    it("shows Couldn't load this item on a row when its product call fails; the other rows are unaffected", async () => {
        const { wrapper } = await open({
            ...cartOk(cartWithMissingProduct200),
            ...products,
            "GET /products/6650a1b2c3d4e5f6071829ff": { status: 404, data: notFoundError },
        });
        const rows = wrapper.findAll(".cm-cart-row");
        expect(rows).toHaveLength(3);
        expect(rows[0].find(".cm-cart-name").text()).toBe(first.name);
        expect(rows[2].find(".cm-cart-name").text()).toBe("Couldn't load this item");
        expect(rows[2].find(".cm-cart-each").exists()).toBe(false);
        // Placeholder only (ECA-30R2): no tin, no stepper, no subtotal; REMOVE stays.
        expect(rows[2].find(".cm-tin").exists()).toBe(false);
        expect(rows[2].find(".cm-qty").exists()).toBe(false);
        expect(rows[2].find(".cm-cart-subtotal").exists()).toBe(false);
        expect(rows[2].find("button.cm-cart-remove").exists()).toBe(true);
        expect(rows[0].find(".cm-cart-subtotal").exists()).toBe(true);
    });

    it("shows the server message, not the empty state, when get-cart fails", async () => {
        const { wrapper } = await open({
            "GET /cart/get-cart": { status: 500, data: serverError },
        });
        expect(wrapper.find("[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find(".cm-cart-empty").exists()).toBe(false);
        expect(wrapper.find(".cm-cart-row").exists()).toBe(false);
    });

    describe("row subtotal", () => {
        const centsProductRoutes = Object.fromEntries(
            centsProducts.map((p) => [`GET /products/${p._id}`, { status: 200, data: p }]),
        );
        const usd = (n) => `$${n.toFixed(2)}`;

        it("each row's subtotal is quantity x the product's price", async () => {
            const { wrapper } = await open({
                ...cartOk(cartWithCents200),
                ...centsProductRoutes,
            });
            const rows = wrapper.findAll(".cm-cart-row");
            expect(rows).toHaveLength(2);
            cartWithCents200.cart.cartItems.forEach((line, i) => {
                const price = centsProducts.find((p) => p._id === line.productId).price;
                expect(rows[i].find(".cm-cart-subtotal").text()).toBe(usd(line.quantity * price));
            });
        });

        it("+ shows the answer's subtotal for that row only, and - goes back", async () => {
            const patch = {
                "PATCH /cart/update-cart-quantity": { status: 200, data: centsUpdatedUp200 },
            };
            const { wrapper } = await open({
                ...cartOk(cartWithCents200),
                ...centsProductRoutes,
                ...patch,
            });
            api.defaults.adapter = fakeAdapter({
                "GET /cart/get-cart": {
                    status: 200,
                    data: { cart: centsUpdatedUp200.updatedCart },
                },
                ...centsProductRoutes,
                ...patch,
            });
            const plus = wrapper.findAll(".cm-cart-row")[0].find("button[aria-label^='Increase']");
            await plus.trigger("click");
            await flushPromises();
            let rows = wrapper.findAll(".cm-cart-row");
            expect(rows[0].find(".cm-qty-value").text()).toBe("4");
            expect(rows[0].find(".cm-cart-subtotal").text()).toBe(usd(4 * centsProducts[0].price));
            expect(rows[1].find(".cm-cart-subtotal").text()).toBe("$49.00");

            const back = {
                message: "Item quantity updated successfully",
                updatedCart: cartWithCents200.cart,
            };
            api.defaults.adapter = fakeAdapter({
                ...cartOk(cartWithCents200),
                ...centsProductRoutes,
                "PATCH /cart/update-cart-quantity": { status: 200, data: back },
            });
            await rows[0].find("button[aria-label^='Decrease']").trigger("click");
            await flushPromises();
            rows = wrapper.findAll(".cm-cart-row");
            expect(rows[0].find(".cm-cart-subtotal").text()).toBe("$59.97");
            expect(rows[1].find(".cm-cart-subtotal").text()).toBe("$49.00");
        });

        it("the stylesheet sets tabular figures on .cm-cart-subtotal", () => {
            // jsdom does not load the stylesheet; the computed style is checked in the verify flow.
            const css = readFileSync(
                resolve(import.meta.dirname, "../../styles/ceremonial-mischief.css"),
                "utf8",
            );
            const block = css.match(/\.cm-cart-subtotal\s*\{[^}]*\}/)?.[0] ?? "";
            expect(block).toContain("font-variant-numeric: tabular-nums");
        });
    });

    describe("change quantity", () => {
        const plusOf = (w, i) =>
            w.findAll(".cm-cart-row")[i].find("button[aria-label^='Increase']");
        const minusOf = (w, i) =>
            w.findAll(".cm-cart-row")[i].find("button[aria-label^='Decrease']");
        const patchRoute = (data) => ({
            "PATCH /cart/update-cart-quantity": { status: 200, data },
        });
        // The cart the fake server holds after the PATCH: the page reloads it, so it must agree.
        const afterPlus = {
            "GET /cart/get-cart": { status: 200, data: { cart: quantityUpdatedUp200.updatedCart } },
        };

        it("+ sends one PATCH with productId and newQuantity", async () => {
            const { wrapper, calls, bodies } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                ...patchRoute(quantityUpdatedUp200),
            });
            expect(wrapper.find(".cm-cart-summary").text()).toMatch(/Total\s*\$4,800\.00/);
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(bodies).toEqual([{ productId: first._id, newQuantity: 3 }]);
            expect(calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(1);
        });

        it("shows 3, $54.00 and TOTAL $66.00 from updatedCart and the count follows", async () => {
            const { wrapper } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                ...patchRoute(quantityUpdatedUp200),
            });
            const store = useCartStore();
            api.defaults.adapter = fakeAdapter({
                ...afterPlus,
                ...products,
                ...patchRoute(quantityUpdatedUp200),
            });
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            const rows = wrapper.findAll(".cm-cart-row");
            expect(rows[0].find(".cm-qty-value").text()).toBe("3");
            expect(rows[0].find(".cm-cart-subtotal").text()).toBe("$5,400.00");
            expect(rows[1].find(".cm-qty-value").text()).toBe("1");
            expect(rows[1].find(".cm-cart-subtotal").text()).toBe("$1,200.00");
            expect(wrapper.find(".cm-cart-summary").text()).toMatch(/Total\s*\$6,600\.00/);
            expect(wrapper.find(".cm-cart-summary").text()).toMatch(/Items\s*4/);
            expect(store.count).toBe(4);
        });

        it("− on a quantity above 1 sends newQuantity - 1", async () => {
            const { wrapper, bodies } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                ...patchRoute(quantityUpdatedDown200),
            });
            await minusOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(bodies).toEqual([{ productId: first._id, newQuantity: 1 }]);
        });

        it("− is disabled at 1 and a click sends no PATCH", async () => {
            const { wrapper, calls } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                ...patchRoute(quantityUpdatedDown200),
            });
            expect(minusOf(wrapper, 1).attributes("disabled")).toBeDefined();
            await minusOf(wrapper, 1).trigger("click");
            await flushPromises();
            expect(calls.filter((c) => c.startsWith("PATCH"))).toEqual([]);
        });

        it("disables every stepper button while the PATCH runs, enables them after", async () => {
            const { wrapper, release } = await open(
                {
                    ...cartOk(cartWithItems200),
                    ...products,
                    ...patchRoute(quantityUpdatedUp200),
                },
                { hold: true },
            );
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            const buttons = wrapper.findAll(".cm-qty-btn");
            expect(buttons).toHaveLength(4);
            for (const b of buttons) expect(b.attributes("disabled")).toBeDefined();
            // The quantity does not change before the answer.
            expect(wrapper.findAll(".cm-cart-row")[0].find(".cm-qty-value").text()).toBe("2");
            release();
            await flushPromises();
            expect(plusOf(wrapper, 0).attributes("disabled")).toBeUndefined();
            expect(plusOf(wrapper, 1).attributes("disabled")).toBeUndefined();
            expect(minusOf(wrapper, 0).attributes("disabled")).toBeUndefined();
        });

        it("a click on another stepper while one PATCH runs sends nothing more", async () => {
            const { wrapper, calls, release } = await open(
                {
                    ...cartOk(cartWithItems200),
                    ...products,
                    ...patchRoute(quantityUpdatedUp200),
                },
                { hold: true },
            );
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            await plusOf(wrapper, 1).trigger("click");
            release();
            await flushPromises();
            expect(calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(1);
        });

        it("a 404 shows the server message under that row and keeps the quantity", async () => {
            const { wrapper } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                "PATCH /cart/update-cart-quantity": { status: 404, data: itemNotFound404 },
            });
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            const rows = wrapper.findAll(".cm-cart-row");
            expect(rows[0].find("[role=alert]").text()).toBe("Item not found in cart");
            expect(rows[1].find("[role=alert]").exists()).toBe(false);
            expect(rows[0].find(".cm-qty-value").text()).toBe("2");
            expect(rows[0].find(".cm-cart-subtotal").text()).toBe("$3,600.00");
            expect(wrapper.find(".cm-cart-summary").text()).toMatch(/Total\s*\$4,800\.00/);
            expect(plusOf(wrapper, 0).attributes("disabled")).toBeUndefined();
        });

        it("TOTAL shows the server's totalPrice, not a sum of the rows", async () => {
            const cart = structuredClone(cartWithItems200);
            cart.cart.totalPrice = 4321;
            const { wrapper } = await open({ ...cartOk(cart), ...products });
            expect(wrapper.find(".cm-cart-summary").text()).toMatch(/Total\s*\$4,321\.00/);
        });
    });

    describe("order total", () => {
        const plusOf = (w, i) =>
            w.findAll(".cm-cart-row")[i].find("button[aria-label^='Increase']");
        const minusOf = (w, i) =>
            w.findAll(".cm-cart-row")[i].find("button[aria-label^='Decrease']");
        const patchRoute = (data) => ({
            "PATCH /cart/update-cart-quantity": { status: 200, data },
        });
        const centsProductRoutes = Object.fromEntries(
            centsProducts.map((p) => [`GET /products/${p._id}`, { status: 200, data: p }]),
        );
        const cents = (text) => Math.round(Number(text.replace(/[$,]/g, "")) * 100);
        const totalOf = (w) => w.find(".cm-cart-summary-total-value").text();
        const rowSum = (w) =>
            w.findAll(".cm-cart-subtotal").reduce((sum, el) => sum + cents(el.text()), 0);

        it("TOTAL equals the sum of the row subtotals", async () => {
            const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
            expect(totalOf(wrapper)).toBe("$4,800.00");
            expect(cents(totalOf(wrapper))).toBe(rowSum(wrapper));
        });

        it("TOTAL equals the row sum for cents prices and rounds a float total", async () => {
            const { wrapper } = await open({
                ...cartOk(cartFloatTotal200),
                ...centsProductRoutes,
            });
            expect(totalOf(wrapper)).toBe("$108.97");
            expect(cents(totalOf(wrapper))).toBe(rowSum(wrapper));
        });

        it("+ moves TOTAL to the answer's totalPrice and it still equals the row sum", async () => {
            const { wrapper } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                ...patchRoute(quantityUpdatedUp200),
            });
            api.defaults.adapter = fakeAdapter({
                "GET /cart/get-cart": {
                    status: 200,
                    data: { cart: quantityUpdatedUp200.updatedCart },
                },
                ...products,
                ...patchRoute(quantityUpdatedUp200),
            });
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(totalOf(wrapper)).toBe("$6,600.00");
            expect(cents(totalOf(wrapper))).toBe(rowSum(wrapper));
        });

        it("- goes back to the first TOTAL", async () => {
            const { wrapper } = await open({
                ...cartOk({ cart: quantityUpdatedUp200.updatedCart }),
                ...products,
                ...patchRoute(quantityUpdatedDown200),
            });
            expect(totalOf(wrapper)).toBe("$6,600.00");
            api.defaults.adapter = fakeAdapter({
                "GET /cart/get-cart": {
                    status: 200,
                    data: { cart: quantityUpdatedDown200.updatedCart },
                },
                ...products,
                ...patchRoute(quantityUpdatedDown200),
            });
            await minusOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(totalOf(wrapper)).toBe("$3,000.00");
            expect(cents(totalOf(wrapper))).toBe(rowSum(wrapper));
        });

        it("a PATCH 404 keeps the old TOTAL, and it still equals the row sum", async () => {
            const { wrapper } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                "PATCH /cart/update-cart-quantity": { status: 404, data: itemNotFound404 },
            });
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(totalOf(wrapper)).toBe("$4,800.00");
            expect(cents(totalOf(wrapper))).toBe(rowSum(wrapper));
        });

        it("keeps the old TOTAL while the PATCH runs", async () => {
            const { wrapper, release } = await open(
                {
                    ...cartOk(cartWithItems200),
                    ...products,
                    ...patchRoute(quantityUpdatedUp200),
                },
                { hold: true },
            );
            await plusOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(totalOf(wrapper)).toBe("$4,800.00");
            release();
            await flushPromises();
        });

        it("shows no summary, not $0.00, when there is no cart (404)", async () => {
            const { wrapper } = await open({
                "GET /cart/get-cart": { status: 404, data: cartNotFound404 },
            });
            expect(wrapper.find(".cm-cart-summary").exists()).toBe(false);
            expect(wrapper.text()).not.toContain("$0.00");
        });
    });

    describe("remove", () => {
        const removeOf = (w, i) => w.findAll(".cm-cart-row")[i].find("button.cm-cart-remove");
        const removeUrl = (p) => `PATCH /cart/${p._id}/remove-from-cart`;
        const getAfter = (updatedCart) => ({
            "GET /cart/get-cart": { status: 200, data: { cart: updatedCart } },
        });
        const usingFirstRemoved = () => ({
            ...getAfter(removedFirst200.updatedCart),
            ...products,
            [removeUrl(first)]: { status: 200, data: removedFirst200 },
        });
        const totalOf = (w) => w.find(".cm-cart-summary-total-value").text();

        it("every row has a REMOVE button named Remove <name>", async () => {
            const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
            expect(removeOf(wrapper, 0).attributes("aria-label")).toBe(`Remove ${first.name}`);
            expect(removeOf(wrapper, 1).attributes("aria-label")).toBe(`Remove ${second.name}`);
        });

        it("removes row 1 from the page, keeps row 2, and shows the answer's TOTAL and Items", async () => {
            const { wrapper, calls, bodies } = await open({
                ...cartOk(cartWithItems200),
                ...products,
            });
            api.defaults.adapter = fakeAdapter(usingFirstRemoved(), calls);
            const store = useCartStore();
            await removeOf(wrapper, 0).trigger("click");
            await flushPromises();
            const rows = wrapper.findAll(".cm-cart-row");
            expect(rows).toHaveLength(1);
            expect(rows[0].find(".cm-cart-name").text()).toBe(second.name);
            expect(totalOf(wrapper)).toBe("$1,200.00");
            expect(wrapper.find(".cm-cart-summary").text()).toMatch(/Items\s*1/);
            expect(store.count).toBe(1);
            expect(store.cart.cartItems.map((i) => i.productId)).not.toContain(first._id);
            expect(calls.filter((c) => c.startsWith("PATCH"))).toEqual([removeUrl(first)]);
            expect(bodies).toEqual([]);
        });

        it("shows the green banner <name> removed from your cart.", async () => {
            const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
            api.defaults.adapter = fakeAdapter(usingFirstRemoved());
            await removeOf(wrapper, 0).trigger("click");
            await flushPromises();
            const banner = wrapper.find(".cm-alert-success");
            expect(banner.attributes("role")).toBe("status");
            expect(banner.text()).toBe(`${first.name} removed from your cart.`);
        });

        it("the banner sits above the layout, outside the list column (Figma 20:4921)", async () => {
            const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
            api.defaults.adapter = fakeAdapter(usingFirstRemoved());
            await removeOf(wrapper, 0).trigger("click");
            await flushPromises();
            const banner = wrapper.find(".cm-removed");
            expect(banner.exists()).toBe(true);
            expect(wrapper.find(".cm-cart-main .cm-removed").exists()).toBe(false);
            expect(wrapper.find(".cm-cart-layout .cm-removed").exists()).toBe(false);
            expect(banner.element.nextElementSibling.classList.contains("cm-cart-layout")).toBe(
                true,
            );
        });

        it("the banner clears on the next quantity change", async () => {
            const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
            api.defaults.adapter = fakeAdapter({
                ...usingFirstRemoved(),
                "PATCH /cart/update-cart-quantity": { status: 200, data: quantityUpdatedUp200 },
            });
            await removeOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-alert-success").exists()).toBe(true);
            await wrapper.find("button[aria-label^='Increase']").trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
        });

        it("disables REMOVE and the steppers while the PATCH runs; a second click sends no second PATCH", async () => {
            const routes = {
                ...cartOk(cartWithItems200),
                ...products,
                [removeUrl(first)]: { status: 200, data: removedFirst200 },
            };
            const { wrapper, bodies, release } = await open(routes, { hold: true });
            await removeOf(wrapper, 0).trigger("click");
            await flushPromises();
            for (const b of wrapper.findAll("button.cm-cart-remove, .cm-qty-btn")) {
                expect(b.attributes("disabled")).toBeDefined();
            }
            await removeOf(wrapper, 0).trigger("click");
            await removeOf(wrapper, 1).trigger("click");
            await flushPromises();
            // The held adapter records the PATCH body before it waits: one entry = one request sent.
            expect(bodies).toHaveLength(1);
            expect(totalOf(wrapper)).toBe("$4,800.00");
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
            Object.assign(routes, getAfter(removedFirst200.updatedCart));
            release();
            await flushPromises();
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(1);
            expect(removeOf(wrapper, 0).attributes("disabled")).toBeUndefined();
        });

        it("removing the last line shows the two empty lines in place: no summary, no banner, no rows", async () => {
            const { wrapper } = await open({
                ...cartOk({ cart: removedFirst200.updatedCart }),
                ...products,
            });
            api.defaults.adapter = fakeAdapter({
                ...getAfter(removedLast200.updatedCart),
                [removeUrl(second)]: { status: 200, data: removedLast200 },
            });
            await removeOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-cart-empty-title").text()).toBe("Nothing in the bowl yet");
            expect(wrapper.find(".cm-cart-empty-text").text()).toBe("Your cart is empty.");
            expect(wrapper.find(".cm-cart-summary").exists()).toBe(false);
            expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
            expect(wrapper.find(".cm-cart-row").exists()).toBe(false);
            expect(useCartStore().count).toBe(0);
        });

        it("a 404 keeps the rows and TOTAL and shows the server text under that row", async () => {
            const { wrapper } = await open({
                ...cartOk(cartWithItems200),
                ...products,
                [removeUrl(first)]: { status: 404, data: itemNotFound404 },
            });
            await removeOf(wrapper, 0).trigger("click");
            await flushPromises();
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
            expect(totalOf(wrapper)).toBe("$4,800.00");
            expect(wrapper.findAll(".cm-cart-row")[0].find("[role=alert]").text()).toBe(
                "Item not found in cart",
            );
            expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
            expect(removeOf(wrapper, 0).attributes("disabled")).toBeUndefined();
        });

        it("a row that could not load can be removed, with no banner", async () => {
            const missing = cartWithMissingProduct200.cart.cartItems[2].productId;
            const { wrapper } = await open({
                ...cartOk(cartWithMissingProduct200),
                ...products,
                [`GET /products/${missing}`]: { status: 404, data: notFoundError },
            });
            const btn = wrapper.find(`button[aria-label="Remove Couldn't load this item"]`);
            expect(btn.exists()).toBe(true);
            const after = { ...cartWithItems200.cart };
            api.defaults.adapter = fakeAdapter({
                ...getAfter(after),
                [`PATCH /cart/${missing}/remove-from-cart`]: {
                    status: 200,
                    data: { message: "Item removed from cart successfully", updatedCart: after },
                },
            });
            await btn.trigger("click");
            await flushPromises();
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
            expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
            expect(totalOf(wrapper)).toBe("$4,800.00");
        });

        it("the stylesheet styles .cm-cart-remove with tokens only", () => {
            const css = readFileSync(
                resolve(import.meta.dirname, "../../styles/ceremonial-mischief.css"),
                "utf8",
            );
            const block = css.match(/\.cm-cart-remove\s*\{[^}]*\}/)?.[0] ?? "";
            expect(block).toContain("var(--text-muted)");
            expect(block).toContain("underline");
            expect(block).not.toMatch(/#[0-9a-f]{3,8}\b/i);
        });
    });

    describe("clear cart", () => {
        const clearUrl = "PUT /cart/clear-cart";
        const clearButton = (w) => w.find("button.cm-cart-clear");
        const dialog = (w) => w.find("[role=dialog]");
        const confirmButton = (w) => dialog(w).find(".btn-primary");
        const keepButton = (w) => dialog(w).find(".btn-secondary");
        const totalOf = (w) => w.find(".cm-cart-summary-total-value").text();
        const afterClear = {
            "GET /cart/get-cart": { status: 200, data: { cart: cleared200.cart } },
        };
        const withClear = (response) => ({
            ...cartOk(cartWithItems200),
            ...products,
            [clearUrl]: response,
        });
        const puts = (calls) => calls.filter((c) => c === clearUrl);

        it("CLEAR CART opens the dialog and sends nothing", async () => {
            const { wrapper, calls } = await open(withClear({ status: 200, data: cleared200 }));
            expect(dialog(wrapper).exists()).toBe(false);
            await clearButton(wrapper).trigger("click");
            expect(dialog(wrapper).exists()).toBe(true);
            expect(puts(calls)).toHaveLength(0);
        });

        it("the dialog counts total quantity (2 + 1 = 3), not lines", async () => {
            const { wrapper } = await open(withClear({ status: 200, data: cleared200 }));
            await clearButton(wrapper).trigger("click");
            expect(dialog(wrapper).find(".cm-confirm-text").text()).toBe(
                "This removes all 3 items.",
            );
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
        });

        it("KEEP ITEMS closes the dialog, keeps rows and TOTAL, sends no PUT", async () => {
            const { wrapper, calls } = await open(withClear({ status: 200, data: cleared200 }));
            // A real click focuses the button first; the dialog hands focus back to it.
            clearButton(wrapper).element.focus();
            await clearButton(wrapper).trigger("click");
            await keepButton(wrapper).trigger("click");
            await flushPromises();
            expect(dialog(wrapper).exists()).toBe(false);
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
            expect(totalOf(wrapper)).toBe("$4,800.00");
            expect(useCartStore().count).toBe(3);
            expect(puts(calls)).toHaveLength(0);
            expect(document.activeElement).toBe(clearButton(wrapper).element);
        });

        it("Esc closes the dialog and sends no PUT", async () => {
            const { wrapper, calls } = await open(withClear({ status: 200, data: cleared200 }));
            await clearButton(wrapper).trigger("click");
            await dialog(wrapper).trigger("keydown", { key: "Escape" });
            await flushPromises();
            expect(dialog(wrapper).exists()).toBe(false);
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
            expect(puts(calls)).toHaveLength(0);
        });

        it("confirm sends one PUT, then shows the empty state, count 0, no summary", async () => {
            const routes = withClear({ status: 200, data: cleared200 });
            const { wrapper, calls } = await open(routes);
            await clearButton(wrapper).trigger("click");
            Object.assign(routes, afterClear);
            await confirmButton(wrapper).trigger("click");
            await flushPromises();
            expect(puts(calls)).toHaveLength(1);
            expect(dialog(wrapper).exists()).toBe(false);
            expect(wrapper.find(".cm-cart-empty-title").text()).toBe("Nothing in the bowl yet");
            expect(wrapper.find(".cm-cart-empty-text").text()).toBe("Your cart is empty.");
            expect(wrapper.find(".cm-cart-summary").exists()).toBe(false);
            expect(wrapper.find(".cm-cart-clear").exists()).toBe(false);
            expect(wrapper.find(".cm-cart-row").exists()).toBe(false);
            expect(useCartStore().count).toBe(0);
            expect(document.activeElement).toBe(wrapper.find(".cm-cart-empty-title").element);
        });

        it("a double click on CLEAR CART in the dialog sends one PUT", async () => {
            const routes = withClear({ status: 200, data: cleared200 });
            const { wrapper, calls, bodies, release } = await open(routes, { hold: true });
            await clearButton(wrapper).trigger("click");
            await confirmButton(wrapper).trigger("click");
            await confirmButton(wrapper).trigger("click");
            await flushPromises();
            // The held adapter records before it waits: one entry = one request sent.
            expect(bodies).toHaveLength(1);
            expect(confirmButton(wrapper).attributes("disabled")).toBeDefined();
            expect(keepButton(wrapper).attributes("disabled")).toBeDefined();
            for (const b of wrapper.findAll("button.cm-cart-remove, .cm-qty-btn")) {
                expect(b.attributes("disabled")).toBeDefined();
            }
            Object.assign(routes, afterClear);
            release();
            await flushPromises();
            expect(puts(calls)).toHaveLength(1);
            expect(wrapper.find(".cm-cart-empty-title").exists()).toBe(true);
        });

        it("404 No items in cart. shows the empty state, no error", async () => {
            const routes = withClear({ status: 404, data: noItemsInCart404 });
            const { wrapper } = await open(routes);
            await clearButton(wrapper).trigger("click");
            Object.assign(routes, afterClear);
            await confirmButton(wrapper).trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-cart-empty-title").exists()).toBe(true);
            expect(wrapper.find(".cm-error").exists()).toBe(false);
            expect(useCartStore().count).toBe(0);
        });

        it("a 500 closes the dialog, keeps rows and TOTAL, shows the message", async () => {
            const { wrapper } = await open(withClear({ status: 500, data: serverError }));
            await clearButton(wrapper).trigger("click");
            await confirmButton(wrapper).trigger("click");
            await flushPromises();
            expect(dialog(wrapper).exists()).toBe(false);
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
            expect(totalOf(wrapper)).toBe("$4,800.00");
            expect(wrapper.find(".cm-error").text()).toBe("Internal Server Error");
            expect(useCartStore().count).toBe(3);
            expect(clearButton(wrapper).attributes("disabled")).toBeUndefined();
        });

        it("opening the dialog again hides the old error", async () => {
            const { wrapper } = await open(withClear({ status: 500, data: serverError }));
            await clearButton(wrapper).trigger("click");
            await confirmButton(wrapper).trigger("click");
            await flushPromises();
            await clearButton(wrapper).trigger("click");
            expect(wrapper.find(".cm-error").exists()).toBe(false);
        });

        it("an empty cart (404 on load) has no CLEAR CART and no dialog", async () => {
            const { wrapper } = await open({
                "GET /cart/get-cart": { status: 404, data: cartNotFound404 },
            });
            expect(wrapper.find(".cm-cart-clear").exists()).toBe(false);
            expect(dialog(wrapper).exists()).toBe(false);
            expect(wrapper.find(".cm-cart-empty-title").exists()).toBe(true);
        });

        it("a cart with no lines (200, emptied) has no CLEAR CART", async () => {
            const { wrapper } = await open(cartOk(cartEmptyList200));
            expect(wrapper.find(".cm-cart-clear").exists()).toBe(false);
        });
    });

    describe("checkout", () => {
        const checkoutUrl = "POST /orders/checkout";
        const clearUrl = "PUT /cart/clear-cart";
        const checkoutButton = (w) => w.find("button.cm-cart-checkout");
        const emptied = { "GET /cart/get-cart": { status: 200, data: cartEmptyList200 } };
        const okRoutes = () => ({
            ...cartOk(cartWithItems200),
            ...products,
            [checkoutUrl]: { status: 201, data: checkedOut201 },
            [clearUrl]: { status: 200, data: cleared200 },
        });
        const count = (calls, url) => calls.filter((c) => c === url).length;
        // The cart the fake server answers with once the order is placed.
        const placeOrder = (routes) => Object.assign(routes, emptied);

        it("CHECK OUT is in the summary, primary, and sends nothing until clicked", async () => {
            const { wrapper, calls } = await open(okRoutes());
            expect(checkoutButton(wrapper).exists()).toBe(true);
            expect(checkoutButton(wrapper).classes()).toContain("btn-primary");
            expect(count(calls, checkoutUrl)).toBe(0);
        });

        it("disables CHECK OUT, steppers, REMOVE and CLEAR CART while the POST runs", async () => {
            const { wrapper } = await open(okRoutes(), { hold: true, holdMethods: ["post"] });
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(checkoutButton(wrapper).attributes("disabled")).toBeDefined();
            expect(checkoutButton(wrapper).attributes("aria-busy")).toBe("true");
            const others = wrapper.findAll(
                ".cm-qty-btn, button.cm-cart-remove, button.cm-cart-clear",
            );
            expect(others.length).toBe(7);
            for (const b of others) expect(b.attributes("disabled")).toBeDefined();
            expect(wrapper.find(".cm-order-placed").exists()).toBe(false);
        });

        it("a second click and Enter while the POST runs send no second POST", async () => {
            const routes = okRoutes();
            const { wrapper, calls, bodies, release } = await open(routes, {
                hold: true,
                holdMethods: ["post"],
            });
            await checkoutButton(wrapper).trigger("click");
            await checkoutButton(wrapper).trigger("click");
            await checkoutButton(wrapper).trigger("keydown", { key: "Enter" });
            await checkoutButton(wrapper).trigger("keyup", { key: "Enter" });
            await flushPromises();
            // The held adapter records before it waits: one entry = one request sent.
            expect(bodies).toHaveLength(1);
            placeOrder(routes);
            release();
            await flushPromises();
            expect(count(calls, checkoutUrl)).toBe(1);
            expect(count(calls, clearUrl)).toBe(1);
        });

        it("on 201 shows ORDER PLACED, the thank-you line, the lines and TOTAL as clicked", async () => {
            const routes = okRoutes();
            const { wrapper, calls } = await open(routes);
            placeOrder(routes);
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(calls.slice(-3)).toEqual([checkoutUrl, clearUrl, "GET /cart/get-cart"]);
            expect(wrapper.find("h1").text()).toBe("Order placed");
            expect(wrapper.find(".cm-order-placed-text").text()).toBe(
                "Thank you. Your matcha is on its way.",
            );
            expect(wrapper.findAll(".cm-order-placed-name").map((n) => n.text())).toEqual([
                `${first.name} × 2`,
                `${second.name} × 1`,
            ]);
            expect(wrapper.findAll(".cm-order-placed-amount").map((n) => n.text())).toEqual([
                "$3,600.00",
                "$1,200.00",
            ]);
            expect(wrapper.find(".cm-order-placed-total-value").text()).toBe("$4,800.00");
            expect(wrapper.find(".cm-cart-row").exists()).toBe(false);
            expect(wrapper.find(".cm-cart-summary").exists()).toBe(false);
            expect(wrapper.text()).not.toContain("Your cart");
            expect(useCartStore().count).toBe(0);
        });

        it("moves the focus to the ORDER PLACED heading", async () => {
            const routes = okRoutes();
            const { wrapper } = await open(routes);
            placeOrder(routes);
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(document.activeElement).toBe(wrapper.find("h1").element);
        });

        it("KEEP SHOPPING on the placed page goes to /", async () => {
            const routes = okRoutes();
            const { wrapper } = await open(routes);
            placeOrder(routes);
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-order-placed a").attributes("href")).toBe("/");
        });

        it("a failing clear still shows ORDER PLACED, reloads the cart, and sends one POST", async () => {
            const routes = okRoutes();
            routes[clearUrl] = { status: 500, data: serverError };
            const { wrapper, calls } = await open(routes);
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(wrapper.find("h1").text()).toBe("Order placed");
            expect(wrapper.find(".cm-order-placed-total-value").text()).toBe("$4,800.00");
            expect(calls.slice(-3)).toEqual([checkoutUrl, clearUrl, "GET /cart/get-cart"]);
            expect(count(calls, checkoutUrl)).toBe(1);
            expect(wrapper.find("[role=alert]").exists()).toBe(false);
        });

        it.each([
            ["No Items to Checkout.", noItemsToCheckout404],
            ["Cart not found.", cartNotFoundOnClear404],
        ])("404 %s shows the server message and no placed state", async (text, data) => {
            const routes = okRoutes();
            routes[checkoutUrl] = { status: 404, data };
            const { wrapper, calls } = await open(routes);
            placeOrder(routes);
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(wrapper.find("[role=alert]").text()).toBe(text);
            expect(wrapper.find(".cm-order-placed").exists()).toBe(false);
            expect(count(calls, clearUrl)).toBe(0);
            // The server says the cart is empty, so the page shows the empty state under the message.
            expect(wrapper.find(".cm-cart-empty").exists()).toBe(true);
        });

        it("a 500 keeps the rows and TOTAL, shows the message, and CHECK OUT works again", async () => {
            const routes = okRoutes();
            routes[checkoutUrl] = { status: 500, data: serverError };
            const { wrapper } = await open(routes);
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(wrapper.find("[role=alert]").text()).toBe("Internal Server Error");
            expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
            expect(wrapper.find(".cm-cart-summary-total-value").text()).toBe("$4,800.00");
            expect(wrapper.find(".cm-order-placed").exists()).toBe(false);
            expect(checkoutButton(wrapper).attributes("disabled")).toBeUndefined();
        });

        it("coming back to /cart after an order shows the empty cart", async () => {
            const routes = okRoutes();
            const { wrapper } = await open(routes);
            placeOrder(routes);
            await checkoutButton(wrapper).trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-order-placed").exists()).toBe(true);
            wrapper.unmount();
            const again = mount(CartPage, { global: { plugins: [wrapper.vm.$router] } });
            await flushPromises();
            expect(again.find(".cm-order-placed").exists()).toBe(false);
            expect(again.find(".cm-cart-empty-title").text()).toBe("Nothing in the bowl yet");
        });
    });
});

describe("CartPage supply (ECA-30)", () => {
    const checkoutUrl = "POST /orders/checkout";
    const checkoutButton = (w) => w.find("button.cm-cart-checkout");
    const blockedLine = (w) => w.find(".cm-cart-blocked");
    const productRoute = (product) => ({
        [`GET /products/${product._id}`]: { status: 200, data: product },
    });
    const withInactive = (inactive) => ({
        ...cartOk(cartWithLine200(inactive._id)),
        ...products,
        ...productRoute(inactive),
    });

    it("an active cart leaves CHECK OUT enabled with no line", async () => {
        const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
        expect(checkoutButton(wrapper).attributes("disabled")).toBeUndefined();
        expect(blockedLine(wrapper).exists()).toBe(false);
        expect(wrapper.find(".cm-tag").exists()).toBe(false);
    });

    it.each([
        [outOfStockProduct, "Out of stock"],
        [discontinuedProduct, "Discontinued"],
        [archivedProduct, "Not for sale right now"],
    ])(
        "an inactive line (%#) shows %s and holds CHECK OUT with the line above it",
        async (inactive, text) => {
            const { wrapper, calls } = await open(withInactive(inactive));
            const rows = wrapper.findAll(".cm-cart-row");
            expect(rows[1].find(".cm-tag").text()).toBe(text);
            expect(rows[0].find(".cm-tag").exists()).toBe(false);
            expect(checkoutButton(wrapper).attributes("disabled")).toBeDefined();
            expect(blockedLine(wrapper).text()).toBe("Remove unavailable items to check out.");
            await checkoutButton(wrapper).trigger("click");
            expect(calls).not.toContain(checkoutUrl);
        },
    );

    it("a line whose product call failed holds CHECK OUT too", async () => {
        const { wrapper } = await open({
            ...cartOk(cartWithMissingProduct200),
            ...products,
            "GET /products/6650a1b2c3d4e5f6071829ff": { status: 404, data: notFoundError },
        });
        expect(checkoutButton(wrapper).attributes("disabled")).toBeDefined();
        expect(blockedLine(wrapper).exists()).toBe(true);
    });

    it("a product still loading does not hold CHECK OUT", async () => {
        api.defaults.adapter = (config) =>
            config.url.startsWith("/products/")
                ? new Promise(() => {})
                : fakeAdapter(cartOk(cartWithItems200))(config);
        useAuthStore().user = shopperDetails;
        const wrapper = mount(CartPage, {
            attachTo: document.body,
            global: { stubs: { RouterLink: true } },
        });
        await flushPromises();
        expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
        expect(checkoutButton(wrapper).attributes("disabled")).toBeUndefined();
        expect(blockedLine(wrapper).exists()).toBe(false);
    });

    it("Remove works on an inactive row and releases CHECK OUT", async () => {
        const routes = withInactive(outOfStockProduct);
        const { wrapper } = await open(routes);
        const removeUrl = `PATCH /cart/${outOfStockProduct._id}/remove-from-cart`;
        Object.assign(routes, {
            [removeUrl]: {
                status: 200,
                data: {
                    message: "Item removed from cart successfully",
                    updatedCart: cartWithItems200.cart,
                },
            },
            ...cartOk({
                cart: { ...cartWithItems200.cart, cartItems: [cartWithItems200.cart.cartItems[0]] },
            }),
        });
        await wrapper.findAll("button.cm-cart-remove")[1].trigger("click");
        await flushPromises();
        expect(wrapper.findAll(".cm-cart-row")).toHaveLength(1);
        expect(wrapper.find(".cm-tag").exists()).toBe(false);
        expect(blockedLine(wrapper).exists()).toBe(false);
        expect(checkoutButton(wrapper).attributes("disabled")).toBeUndefined();
    });

    it("a checkout 400 shows the server message, keeps the rows and asks for the products again", async () => {
        const routes = {
            ...cartOk(cartWithItems200),
            ...products,
            [checkoutUrl]: { status: 400, data: unavailableItems400 },
        };
        const { wrapper, calls } = await open(routes);
        // The second product is switched off behind the page.
        Object.assign(
            routes,
            productRoute({ ...second, isActive: false, unavailableReason: "discontinued" }),
        );
        await checkoutButton(wrapper).trigger("click");
        await flushPromises();
        expect(calls.filter((c) => c === checkoutUrl)).toHaveLength(1);
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe(
            "Remove unavailable items to check out.",
        );
        expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
        expect(wrapper.find(".cm-order-placed").exists()).toBe(false);
        expect(calls.filter((c) => c === `GET /products/${second._id}`)).toHaveLength(2);
        expect(wrapper.findAll(".cm-cart-row")[1].find(".cm-tag").text()).toBe("Discontinued");
        expect(checkoutButton(wrapper).attributes("disabled")).toBeDefined();
        expect(blockedLine(wrapper).exists()).toBe(true);
    });

    it("a checkout 500 does not ask for the products again", async () => {
        const { wrapper, calls } = await open({
            ...cartOk(cartWithItems200),
            ...products,
            [checkoutUrl]: { status: 500, data: serverError },
        });
        await checkoutButton(wrapper).trigger("click");
        await flushPromises();
        expect(calls.filter((c) => c === `GET /products/${first._id}`)).toHaveLength(1);
    });

    it("a row at 5 has + disabled with the cap line and sends nothing on click", async () => {
        const { wrapper, calls, bodies } = await open({ ...cartOk(cartAtCap200), ...products });
        const rows = wrapper.findAll(".cm-cart-row");
        const plus = rows[0].find(`button[aria-label='Increase quantity of ${first.name}']`);
        expect(rows[0].find(".cm-qty-value").text()).toBe("5");
        expect(plus.attributes("disabled")).toBeDefined();
        expect(rows[0].find(".cm-limit").text()).toBe("Limited supply: max 5");
        expect(rows[1].find(".cm-limit").exists()).toBe(false);
        await plus.trigger("click");
        expect(bodies).toEqual([]);
        expect(calls.filter((c) => c.startsWith("PATCH"))).toEqual([]);
    });

    it("an update the server refuses (400) shows its message under the row and keeps the quantity", async () => {
        const { wrapper } = await open({
            ...cartOk(cartWithItems200),
            ...products,
            "PATCH /cart/update-cart-quantity": { status: 400, data: limitedSupply400 },
        });
        const row = wrapper.findAll(".cm-cart-row")[0];
        await row.find(`button[aria-label='Increase quantity of ${first.name}']`).trigger("click");
        await flushPromises();
        expect(row.find("[role=alert]").text()).toBe("Limited supply: max 5");
        expect(row.find(".cm-qty-value").text()).toBe("2");
        expect(row.find(".cm-cart-subtotal").text()).toBe("$3,600.00");
    });
});

describe("CartPage summary dash (ECA-30R2)", () => {
    const missingId = "6650a1b2c3d4e5f6071829ff";
    const summary = (w) => w.find(".cm-cart-summary");
    const itemsText = (w) => w.find(".cm-cart-summary-value").text();
    const totalText = (w) => w.find(".cm-cart-summary-total-value").text();
    const failing = { [`GET /products/${missingId}`]: { status: 404, data: notFoundError } };

    it("a row that cannot load turns Items and TOTAL into a dash, with no amount; CHECK OUT stays held", async () => {
        const { wrapper } = await open({
            ...cartOk(cartWithMissingProduct200),
            ...products,
            ...failing,
        });
        expect(itemsText(wrapper)).toBe("—");
        expect(totalText(wrapper)).toBe("—");
        expect(summary(wrapper).text()).not.toContain("$");
        expect(wrapper.find(".cm-cart-blocked").text()).toBe(
            "Remove unavailable items to check out.",
        );
        expect(wrapper.find("button.cm-cart-checkout").attributes("disabled")).toBeDefined();
    });

    it("a cart where every product loads keeps the real Items and TOTAL", async () => {
        const { wrapper } = await open({ ...cartOk(cartWithItems200), ...products });
        expect(itemsText(wrapper)).toBe("3");
        expect(totalText(wrapper)).toBe("$4,800.00");
    });

    it("a max-5 cart keeps its real Items and TOTAL", async () => {
        const { wrapper } = await open({ ...cartOk(cartAtCap200), ...products });
        expect(itemsText(wrapper)).toBe(String(cartAtCap200.cart.cartItems[0].quantity + 1));
        expect(totalText(wrapper)).toMatch(/^\$[\d,]+\.\d{2}$/);
    });

    it("products still loading keep the numbers", async () => {
        api.defaults.adapter = (config) =>
            config.url.startsWith("/products/")
                ? new Promise(() => {})
                : fakeAdapter(cartOk(cartWithMissingProduct200))(config);
        useAuthStore().user = shopperDetails;
        const wrapper = mount(CartPage, {
            attachTo: document.body,
            global: { stubs: { RouterLink: true } },
        });
        await flushPromises();
        expect(itemsText(wrapper)).toBe("7");
        expect(totalText(wrapper)).toMatch(/^\$/);
    });

    it("an inactive product with a known price keeps the numbers", async () => {
        const { wrapper } = await open({
            ...cartOk(cartWithLine200(outOfStockProduct._id)),
            ...products,
            [`GET /products/${outOfStockProduct._id}`]: { status: 200, data: outOfStockProduct },
        });
        expect(wrapper.find(".cm-cart-blocked").exists()).toBe(true);
        expect(itemsText(wrapper)).not.toBe("—");
        expect(totalText(wrapper)).toMatch(/^\$/);
    });

    it("removing the failed row brings the numbers back", async () => {
        const routes = {
            ...cartOk(cartWithMissingProduct200),
            ...products,
            ...failing,
        };
        const { wrapper } = await open(routes);
        Object.assign(routes, {
            [`PATCH /cart/${missingId}/remove-from-cart`]: {
                status: 200,
                data: {
                    message: "Item removed from cart successfully",
                    updatedCart: cartWithItems200.cart,
                },
            },
            ...cartOk(cartWithItems200),
        });
        const rows = wrapper.findAll(".cm-cart-row");
        await rows[2].find("button.cm-cart-remove").trigger("click");
        await flushPromises();
        expect(wrapper.findAll(".cm-cart-row")).toHaveLength(2);
        expect(itemsText(wrapper)).toBe("3");
        expect(totalText(wrapper)).toBe("$4,800.00");
        expect(wrapper.find(".cm-cart-blocked").exists()).toBe(false);
    });

    it("after a checkout 400 the product failing to load on the retry turns the summary into a dash", async () => {
        const routes = {
            ...cartOk(cartWithItems200),
            ...products,
            "POST /orders/checkout": { status: 400, data: unavailableItems400 },
        };
        const { wrapper } = await open(routes);
        expect(itemsText(wrapper)).toBe("3");
        Object.assign(routes, {
            [`GET /products/${second._id}`]: { status: 500, data: serverError },
        });
        await wrapper.find("button.cm-cart-checkout").trigger("click");
        await flushPromises();
        expect(itemsText(wrapper)).toBe("—");
    });
});
