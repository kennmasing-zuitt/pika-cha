import { flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../api.js";
import { fakeAdapter } from "../mocks/http.js";
import { adminDetails, shopperDetails } from "../mocks/users.js";
import AdminPage from "../mods/admin/pages/AdminPage.vue";
import { installGuards, routes } from "./index.js";

const original = api.defaults.adapter;
beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
});
afterEach(() => {
    api.defaults.adapter = original;
});

const layout = () => routes.find((r) => r.path === "/");

// A memory router with the real guards. `details` answers GET /users/details for a saved token.
async function goTo(path, { token, details } = {}) {
    if (token) localStorage.setItem("token", token);
    api.defaults.adapter = fakeAdapter(
        details ? { "GET /users/details": { status: 200, data: details } } : {},
    );
    const router = installGuards(createRouter({ history: createMemoryHistory(), routes }));
    await router.push(path);
    await flushPromises();
    return router.currentRoute.value;
}

describe("router", () => {
    it("renders the catch-all 404 inside the app layout", () => {
        const names = layout().children.map((r) => r.name);
        expect(names).toContain("Error");
        expect(routes.some((r) => r.path.includes("pathMatch"))).toBe(false);
    });

    it("has Register, Log in and Admin inside the app layout", () => {
        const paths = Object.fromEntries(layout().children.map((r) => [r.name, r.path]));
        expect(paths.Register).toBe("register");
        expect(paths.Login).toBe("login");
        expect(paths.Admin).toBe("admin");
    });

    it("has the public Product route inside the app layout", () => {
        const product = layout().children.find((r) => r.name === "Product");
        expect(product.path).toBe("products/:productId");
        expect(product.meta?.role).toBeUndefined();
    });

    it("marks /admin as admin-only", () => {
        const admin = layout().children.find((r) => r.name === "Admin");
        expect(admin.meta.role).toBe("admin");
    });

    it("serves the products dashboard at the same /admin route (name, path, meta unchanged)", () => {
        const admin = layout().children.find((r) => r.name === "Admin");
        expect(admin).toMatchObject({ path: "admin", name: "Admin", meta: { role: "admin" } });
        expect(admin.component).toBe(AdminPage);
        expect(AdminPage.__name).toBe("AdminPage");
        expect(layout().children.some((r) => r.path.includes("dashboard"))).toBe(false);
    });
});

describe("cart route", () => {
    it("is /cart, named Cart, for shoppers", () => {
        const cart = layout().children.find((r) => r.name === "Cart");
        expect(cart).toMatchObject({ path: "cart", name: "Cart", meta: { role: "shopper" } });
    });

    it("adds no other route", () => {
        expect(layout().children.map((r) => r.name)).toEqual([
            "Home",
            "Product",
            "Register",
            "Login",
            "Admin",
            "Cart",
            "Error",
        ]);
    });

    it("sends a guest from /cart to Log in", async () => {
        expect((await goTo("/cart")).name).toBe("Login");
    });

    it("sends an admin from /cart to Admin", async () => {
        const route = await goTo("/cart", { token: "T", details: adminDetails });
        expect(route.name).toBe("Admin");
    });

    it("lets a shopper in, also on a reload with a saved token", async () => {
        const route = await goTo("/cart", { token: "T", details: shopperDetails });
        expect(route.name).toBe("Cart");
    });
});

describe("admin guard", () => {
    it("sends a guest from /admin to Log in", async () => {
        expect((await goTo("/admin")).name).toBe("Login");
    });

    it("sends a shopper from /admin to Home", async () => {
        const route = await goTo("/admin", { token: "T", details: shopperDetails });
        expect(route.name).toBe("Home");
    });

    it("lets an admin in, also on a reload with a saved token", async () => {
        const route = await goTo("/admin", { token: "T", details: adminDetails });
        expect(route.name).toBe("Admin");
    });

    it("leaves other routes open to a guest", async () => {
        expect((await goTo("/register")).name).toBe("Register");
        expect((await goTo("/")).name).toBe("Home");
    });

    it("opens /products/:id for a guest without a redirect", async () => {
        const route = await goTo("/products/6650a1b2c3d4e5f607182931");
        expect(route.name).toBe("Product");
        expect(route.params.productId).toBe("6650a1b2c3d4e5f607182931");
    });
});

describe("logged-in guard", () => {
    const child = (name) => layout().children.find((r) => r.name === name);

    it("marks Log in and Register as guest-only, paths unchanged", () => {
        expect(child("Login")).toMatchObject({ path: "login", meta: { guestOnly: true } });
        expect(child("Register")).toMatchObject({ path: "register", meta: { guestOnly: true } });
    });

    it("lets a guest open /login and /register", async () => {
        expect((await goTo("/login")).name).toBe("Login");
        expect((await goTo("/register")).name).toBe("Register");
    });

    it("sends a shopper from /login and /register to Home", async () => {
        for (const path of ["/login", "/register"]) {
            const route = await goTo(path, { token: "T", details: shopperDetails });
            expect(route.name).toBe("Home");
            expect(route.path).toBe("/");
        }
    });

    it("sends an admin from /login and /register to Admin", async () => {
        for (const path of ["/login", "/register"]) {
            const route = await goTo(path, { token: "T", details: adminDetails });
            expect(route.name).toBe("Admin");
            expect(route.path).toBe("/admin");
        }
    });

    it("opens /login when the saved token is no longer valid, and clears it", async () => {
        localStorage.setItem("token", "OLD");
        api.defaults.adapter = fakeAdapter({
            "GET /users/details": { status: 401, data: { message: "Unauthorized" } },
        });
        const router = installGuards(createRouter({ history: createMemoryHistory(), routes }));
        await router.push("/login");
        await flushPromises();
        expect(router.currentRoute.value.name).toBe("Login");
        expect(localStorage.getItem("token")).toBeNull();
    });

    it("sends a shopper from /login?registered=1 to / without the notice", async () => {
        const route = await goTo("/login?registered=1", { token: "T", details: shopperDetails });
        expect(route.path).toBe("/");
        expect(route.query.registered).toBeUndefined();
    });
});
