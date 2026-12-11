import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { RouterView, createMemoryHistory, createRouter } from "vue-router";
import { api } from "../api.js";
import {
    cartEmptyList200,
    cartNotFound404,
    cartWithItems200,
    checkedOut201,
    cleared200,
} from "../mocks/cart.js";
import { fakeAdapter } from "../mocks/http.js";
import { mockDevice } from "../mocks/matchMedia.js";
import { activeProducts } from "../mocks/products.js";
import { adminDetails, badToken403, shopperDetails } from "../mocks/users.js";
import { initTheme } from "../lib/theme.js";
import { useCartStore } from "../mods/cart/cart.store.js";
import { installGuards, routes } from "../router/index.js";
import AppLayout from "./AppLayout.vue";

const adapter = (status, data, cart = { status: 404, data: cartNotFound404 }) =>
    fakeAdapter({
        "GET /products/active": { status: 200, data: activeProducts },
        "GET /cart/get-cart": cart,
        ...(status ? { "GET /users/details": { status, data } } : {}),
    });

beforeEach(() => {
    localStorage.clear();
    mockDevice("light");
    initTheme();
    api.defaults.adapter = adapter();
});

// `token` set = a saved session; the guard's restore() loads the user like a page reload does.
async function open(path, { token, details, cart } = {}) {
    if (token) localStorage.setItem("token", token);
    if (details) api.defaults.adapter = adapter(200, details, cart);
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = installGuards(createRouter({ history: createMemoryHistory(), routes }));
    router.push(path);
    await router.isReady();
    const wrapper = mount(RouterView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    return { wrapper, router };
}

const navLinks = (wrapper) =>
    wrapper
        .findAll(".cm-nav .navbar-nav > *")
        .map((el) => [el.text(), el.attributes("href") ?? null]);

describe("AppLayout", () => {
    it.each(["/", "/nope"])("renders the theme toggle last in the nav on %s", async (path) => {
        const { wrapper } = await open(path);
        const inner = wrapper.find(".cm-nav-inner");
        expect(wrapper.findComponent(AppLayout).exists()).toBe(true);
        const last = inner.element.lastElementChild;
        expect(last.classList.contains("cm-theme-toggle")).toBe(true);
        expect(wrapper.findAll(".cm-theme-toggle")).toHaveLength(1);
    });

    it("guest: Shop, Log in, Register, then the theme toggle", async () => {
        const { wrapper } = await open("/");
        expect(navLinks(wrapper)).toEqual([
            ["Shop", "/"],
            ["Log in", "/login"],
            ["Register", "/register"],
        ]);
        expect(wrapper.find(".cm-nav-inner").element.lastElementChild.className).toContain(
            "cm-theme-toggle",
        );
    });

    it("shopper: Shop, Cart, Log out", async () => {
        const { wrapper } = await open("/", { token: "T", details: shopperDetails });
        expect(navLinks(wrapper)).toEqual([
            ["Shop", "/"],
            ["Cart", "/cart"],
            ["Log out", null],
        ]);
        const out = wrapper.find(".cm-nav button.nav-link");
        expect(out.attributes("type")).toBe("button");
        expect(wrapper.find(".cm-nav-inner").element.lastElementChild.className).toContain(
            "cm-theme-toggle",
        );
    });

    it("shows the total quantity next to Cart (2 + 1 = 3)", async () => {
        const { wrapper } = await open("/", {
            token: "T",
            details: shopperDetails,
            cart: { status: 200, data: cartWithItems200 },
        });
        const cart = wrapper
            .findAll(".cm-nav .nav-link")
            .find((a) => a.attributes("href") === "/cart");
        expect(cart.find(".cm-cart-count").text()).toBe("3");
    });

    it("hides the count badge after the cart is cleared", async () => {
        const { wrapper } = await open("/", {
            token: "T",
            details: shopperDetails,
            cart: { status: 200, data: cartWithItems200 },
        });
        expect(wrapper.find(".cm-cart-count").text()).toBe("3");
        api.defaults.adapter = fakeAdapter({
            "PUT /cart/clear-cart": { status: 200, data: cleared200 },
            "GET /cart/get-cart": { status: 200, data: { cart: cleared200.cart } },
        });
        await useCartStore().emptyCart();
        await flushPromises();
        expect(wrapper.find(".cm-cart-count").exists()).toBe(false);
    });

    it("hides the count badge after a successful checkout", async () => {
        const { wrapper } = await open("/", {
            token: "T",
            details: shopperDetails,
            cart: { status: 200, data: cartWithItems200 },
        });
        expect(wrapper.find(".cm-cart-count").text()).toBe("3");
        api.defaults.adapter = fakeAdapter({
            "POST /orders/checkout": { status: 201, data: checkedOut201 },
            "PUT /cart/clear-cart": { status: 200, data: cleared200 },
            "GET /cart/get-cart": { status: 200, data: cartEmptyList200 },
        });
        expect((await useCartStore().checkout()).ok).toBe(true);
        await flushPromises();
        expect(wrapper.find(".cm-cart-count").exists()).toBe(false);
    });

    it.each([
        ["a shopper with no cart (404)", { token: "T", details: shopperDetails }],
        ["an admin", { token: "T", details: adminDetails }],
        ["a guest", {}],
    ])("shows no count badge for %s", async (_who, options) => {
        const { wrapper } = await open("/", options);
        expect(wrapper.find(".cm-cart-count").exists()).toBe(false);
    });

    it("admin: Shop, Dashboard, Log out", async () => {
        const { wrapper } = await open("/", { token: "T", details: adminDetails });
        expect(navLinks(wrapper)).toEqual([
            ["Shop", "/"],
            ["Dashboard", "/admin"],
            ["Log out", null],
        ]);
    });

    it("keeps the guest nav when the saved token is refused", async () => {
        localStorage.setItem("token", "BAD");
        api.defaults.adapter = adapter(403, badToken403);
        const { wrapper } = await open("/");
        expect(navLinks(wrapper).map(([text]) => text)).toEqual(["Shop", "Log in", "Register"]);
        expect(localStorage.getItem("token")).toBeNull();
    });

    it("Log out empties the session, goes to /login and shows the guest nav", async () => {
        const { wrapper, router } = await open("/", { token: "T", details: shopperDetails });
        await wrapper.find(".cm-nav button.nav-link").trigger("click");
        await flushPromises();
        expect(localStorage.getItem("token")).toBeNull();
        expect(router.currentRoute.value.path).toBe("/login");
        expect(navLinks(wrapper).map(([text]) => text)).toEqual(["Shop", "Log in", "Register"]);
    });

    it("brand is Pika Cha with the 抹茶 mark, and no Uji · Kyoto in the nav", async () => {
        const { wrapper } = await open("/");
        const brand = wrapper.find(".cm-brand");
        expect(brand.attributes("href")).toBe("/");
        expect(brand.find(".cm-brand-name").text()).toBe("Pika Cha");
        expect(brand.find(".cm-brand-mark").text()).toBe("抹茶");
        expect(brand.find(".cm-brand-mark").attributes("aria-hidden")).toBe("true");
        expect(wrapper.find(".cm-nav").text()).not.toContain("Uji · Kyoto");
    });

    it("footer: wordmark, approved line, 一期一会 and the copyright, inside .container-max", async () => {
        const { wrapper } = await open("/");
        const footer = wrapper.find("footer .container-max");
        expect(footer.exists()).toBe(true);
        expect(footer.find(".cm-footer-brand").text()).toBe("Pika Cha");
        expect(footer.find(".cm-footer-line").text()).toBe(
            "Matcha from Uji and Kyoto. Shipped worldwide.",
        );
        expect(footer.find(".cm-footer-kanji").text()).toBe("一期一会");
        expect(footer.find(".cm-footer-kanji").attributes("aria-hidden")).toBe("true");
        expect(footer.find(".cm-footer-copy").text()).toBe("© 2026 PIKA CHA");
    });

    it("keeps nav, main and footer content in .container-max", async () => {
        const { wrapper } = await open("/");
        expect(wrapper.find("nav .container-max").exists()).toBe(true);
        expect(wrapper.find(".container-max > main").exists()).toBe(true);
        expect(wrapper.find("footer .container-max").exists()).toBe(true);
    });
});
