import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { Offcanvas } from "bootstrap";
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

// The links and the theme switch live in the drawer body (an inline row from 768px up).
const lastInDrawer = (wrapper) =>
    wrapper.find("#main-nav .offcanvas-body").element.lastElementChild;

const navLinks = (wrapper) =>
    wrapper
        .findAll(".cm-nav .navbar-nav > *")
        .map((el) => [el.text(), el.attributes("href") ?? null]);

describe("AppLayout", () => {
    it.each(["/", "/nope"])("renders the theme toggle last in the drawer on %s", async (path) => {
        const { wrapper } = await open(path);
        expect(wrapper.findComponent(AppLayout).exists()).toBe(true);
        expect(lastInDrawer(wrapper).classList.contains("cm-theme-toggle")).toBe(true);
        expect(wrapper.findAll(".cm-theme-toggle")).toHaveLength(1);
    });

    it("guest: Shop, Log in, Register, then the theme toggle", async () => {
        const { wrapper } = await open("/");
        expect(navLinks(wrapper)).toEqual([
            ["Shop", "/"],
            ["Log in", "/login"],
            ["Register", "/register"],
        ]);
        expect(lastInDrawer(wrapper).className).toContain("cm-theme-toggle");
    });

    it("shopper: Shop, Cart, Orders, Profile, Log out, then the theme toggle", async () => {
        const { wrapper } = await open("/", { token: "T", details: shopperDetails });
        expect(navLinks(wrapper)).toEqual([
            ["Shop", "/"],
            ["Cart", "/cart"],
            ["Orders", "/orders"],
            ["Profile", "/profile"],
            ["Log out", null],
        ]);
        const out = wrapper.find(".cm-nav button.nav-link");
        expect(out.attributes("type")).toBe("button");
        expect(lastInDrawer(wrapper).className).toContain("cm-theme-toggle");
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
        expect(wrapper.find(".cm-cart-link .cm-cart-count").text()).toBe("3");
    });

    it("hides the count badge after the cart is cleared", async () => {
        const { wrapper } = await open("/", {
            token: "T",
            details: shopperDetails,
            cart: { status: 200, data: cartWithItems200 },
        });
        expect(wrapper.findAll(".cm-cart-count").map((el) => el.text())).toEqual(["3", "3"]);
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
        expect(wrapper.findAll(".cm-cart-count").map((el) => el.text())).toEqual(["3", "3"]);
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

    it("keeps the cart icon without a pill when a shopper's cart is empty", async () => {
        const { wrapper } = await open("/", { token: "T", details: shopperDetails });
        expect(wrapper.find(".cm-cart-link").exists()).toBe(true);
        expect(wrapper.find(".cm-cart-link .cm-cart-count").exists()).toBe(false);
    });

    it("admin: Shop, the Dashboard menu, Profile, Log out, and no cart or Orders link", async () => {
        const { wrapper } = await open("/", { token: "T", details: adminDetails });
        const items = wrapper.findAll(".cm-nav .navbar-nav > *");
        expect(items).toHaveLength(4);
        expect(items[0].attributes("href")).toBe("/");
        expect(items[1].classes()).toContain("cm-dash");
        expect(items[2].attributes("href")).toBe("/profile");
        expect(items[2].text()).toBe("Profile");
        expect(items[3].text()).toBe("Log out");
        expect(wrapper.find('.cm-nav a[href="/orders"]').exists()).toBe(false);
        expect(
            wrapper.findAll(".cm-dash-link").map((a) => [a.text(), a.attributes("href")]),
        ).toEqual([
            ["Products", "/dashboard"],
            ["Orders", "/dashboard?view=orders"],
            ["Users", "/dashboard?view=users"],
        ]);
        expect(wrapper.find('.cm-nav a[href="/cart"]').exists()).toBe(false);
        expect(wrapper.find(".cm-cart-link").exists()).toBe(false);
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

describe("AppLayout phone bar and drawer", () => {
    const withCart = {
        token: "T",
        details: shopperDetails,
        cart: { status: 200, data: cartWithItems200 },
    };

    it("shopper: cart icon with the count 3, named Cart, before the menu button, phones only", async () => {
        const { wrapper } = await open("/", withCart);
        const link = wrapper.find(".cm-nav-inner > .cm-cart-link");
        expect(link.attributes("href")).toBe("/cart");
        expect(link.attributes("aria-label")).toBe("Cart");
        expect(link.find("i.bi-cart").exists()).toBe(true);
        expect(link.find(".cm-cart-count").text()).toBe("3");
        expect(link.classes()).toContain("d-md-none");
        const kids = [...wrapper.find(".cm-nav-inner").element.children];
        expect(kids.indexOf(link.element)).toBeLessThan(
            kids.indexOf(wrapper.find(".cm-menu-btn").element),
        );
    });

    it.each([
        ["a guest", {}],
        ["an admin", { token: "T", details: adminDetails }],
    ])("%s gets no cart icon in the bar", async (_who, options) => {
        const { wrapper } = await open("/", options);
        expect(wrapper.find(".cm-cart-link").exists()).toBe(false);
    });

    it.each([
        ["a guest", {}],
        ["an admin", { token: "T", details: adminDetails }],
        ["a shopper", { token: "T", details: shopperDetails }],
    ])("%s has the menu button wired to the drawer", async (_who, options) => {
        const { wrapper } = await open("/", options);
        const button = wrapper.find(".navbar-toggler.cm-menu-btn");
        expect(button.attributes("aria-label")).toBe("Open menu");
        expect(button.attributes("data-bs-toggle")).toBe("offcanvas");
        expect(button.attributes("data-bs-target")).toBe("#main-nav");
        const drawer = wrapper.find("#main-nav");
        expect(drawer.classes()).toEqual(expect.arrayContaining(["offcanvas", "offcanvas-end"]));
        const close = drawer.find(".offcanvas-header .cm-menu-btn");
        expect(close.attributes("aria-label")).toBe("Close menu");
        expect(close.attributes("data-bs-dismiss")).toBe("offcanvas");
    });

    it("the drawer and the 768px+ row are one element: Orders and Profile sit in it, nothing sits under the bar", async () => {
        const { wrapper } = await open("/", withCart);
        const drawer = wrapper.find("#main-nav");
        expect(drawer.findAll(".navbar-nav a").map((a) => a.text().replace(/\d+$/, ""))).toEqual([
            "Shop",
            "Cart",
            "Orders",
            "Profile",
        ]);
        expect(wrapper.findAll(".cm-nav a").filter((a) => a.text() === "Orders")).toHaveLength(1);
        expect([...wrapper.find(".cm-nav-inner").element.children]).toHaveLength(4);
        expect(wrapper.find(".cm-nav .cm-strip").exists()).toBe(false);
        expect(lastInDrawer(wrapper).className).toContain("cm-theme-toggle");
    });

    describe("drawer behaviour", () => {
        // Bootstrap finds the drawer by id in the document, so mount into document.body. jsdom has no
        // CSS transitions: Bootstrap's own shown/hidden events say when it has finished.
        async function openDrawer() {
            localStorage.setItem("token", "T");
            api.defaults.adapter = adapter(200, shopperDetails, {
                status: 200,
                data: cartWithItems200,
            });
            const pinia = createPinia();
            setActivePinia(pinia);
            const router = installGuards(createRouter({ history: createMemoryHistory(), routes }));
            router.push("/");
            await router.isReady();
            const wrapper = mount(RouterView, {
                attachTo: document.body,
                global: { plugins: [pinia, router] },
            });
            await flushPromises();
            const el = document.getElementById("main-nav");
            await once(el, "shown.bs.offcanvas", () => Offcanvas.getOrCreateInstance(el).show());
            return { wrapper, router, el };
        }

        const once = (el, event, act) =>
            new Promise((resolve) => {
                el.addEventListener(event, resolve, { once: true });
                act();
            });

        it("opens with .show and closes on Escape", async () => {
            const { wrapper, el } = await openDrawer();
            expect(el.classList.contains("show")).toBe(true);
            await once(el, "hidden.bs.offcanvas", () =>
                el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
            );
            expect(el.classList.contains("show")).toBe(false);
            wrapper.unmount();
        });

        it("closes on the drawer's own menu button", async () => {
            const { wrapper, el } = await openDrawer();
            await once(el, "hidden.bs.offcanvas", () =>
                el.querySelector("[data-bs-dismiss]").click(),
            );
            expect(el.classList.contains("show")).toBe(false);
            wrapper.unmount();
        });

        it("closes on a route change", async () => {
            const { wrapper, router, el } = await openDrawer();
            await once(el, "hidden.bs.offcanvas", () => router.push("/nope"));
            expect(el.classList.contains("show")).toBe(false);
            wrapper.unmount();
        });
    });
});
