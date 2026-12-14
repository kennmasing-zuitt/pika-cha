import { flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../api.js";
import { fakeAdapter } from "../mocks/http.js";
import { adminDetails, shopperDetails } from "../mocks/users.js";
import DashboardPage from "../mods/admin/pages/DashboardPage.vue";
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

    it("has Register, Log in and Dashboard inside the app layout", () => {
        const paths = Object.fromEntries(layout().children.map((r) => [r.name, r.path]));
        expect(paths.Register).toBe("register");
        expect(paths.Login).toBe("login");
        expect(paths.Dashboard).toBe("dashboard");
    });

    it("has the public Product route inside the app layout", () => {
        const product = layout().children.find((r) => r.name === "Product");
        expect(product.path).toBe("products/:productId");
        expect(product.meta?.role).toBeUndefined();
    });

    it("serves the dashboard at /dashboard, named Dashboard, for admins", () => {
        const dashboard = layout().children.find((r) => r.name === "Dashboard");
        expect(dashboard).toMatchObject({
            path: "dashboard",
            name: "Dashboard",
            meta: { role: "admin" },
        });
        expect(dashboard.component).toBe(DashboardPage);
        expect(DashboardPage.__name).toBe("DashboardPage");
    });

    it("redirects /admin to the Dashboard route and the name Admin is gone", () => {
        const admin = layout().children.find((r) => r.path === "admin");
        expect(admin.redirect).toEqual({ name: "Dashboard" });
        expect(layout().children.some((r) => r.name === "Admin")).toBe(false);
    });
});

describe("cart route", () => {
    it("is /cart, named Cart, for shoppers", () => {
        const cart = layout().children.find((r) => r.name === "Cart");
        expect(cart).toMatchObject({ path: "cart", name: "Cart", meta: { role: "shopper" } });
    });

    it("adds only the Orders and Profile routes after Cart", () => {
        expect(layout().children.map((r) => r.name ?? `redirect ${r.path}`)).toEqual([
            "Home",
            "Product",
            "Register",
            "Login",
            "Dashboard",
            "redirect admin",
            "Cart",
            "Orders",
            "Profile",
            "Error",
        ]);
    });

    it("sends a guest from /cart to Log in", async () => {
        expect((await goTo("/cart")).name).toBe("Login");
    });

    it("sends an admin from /cart to Dashboard", async () => {
        const route = await goTo("/cart", { token: "T", details: adminDetails });
        expect(route.name).toBe("Dashboard");
    });

    it("lets a shopper in, also on a reload with a saved token", async () => {
        const route = await goTo("/cart", { token: "T", details: shopperDetails });
        expect(route.name).toBe("Cart");
    });
});

describe("admin guard", () => {
    it.each(["/dashboard", "/admin"])("sends a guest from %s to Log in", async (path) => {
        expect((await goTo(path)).name).toBe("Login");
    });

    it.each(["/dashboard", "/admin"])("sends a shopper from %s to Home", async (path) => {
        const route = await goTo(path, { token: "T", details: shopperDetails });
        expect(route.name).toBe("Home");
    });

    it("lets an admin in, also on a reload with a saved token", async () => {
        const route = await goTo("/dashboard", { token: "T", details: adminDetails });
        expect(route.name).toBe("Dashboard");
    });

    it("ends an admin typing /admin on /dashboard, keeping the query", async () => {
        const route = await goTo("/admin?view=users", { token: "T", details: adminDetails });
        expect(route.name).toBe("Dashboard");
        expect(route.path).toBe("/dashboard");
        expect(route.query.view).toBe("users");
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

    it("sends an admin from /login and /register to /dashboard", async () => {
        for (const path of ["/login", "/register"]) {
            const route = await goTo(path, { token: "T", details: adminDetails });
            expect(route.name).toBe("Dashboard");
            expect(route.path).toBe("/dashboard");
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

describe("account routes (ECA-35)", () => {
    const child = (name) => layout().children.find((r) => r.name === name);
    const before = (name) =>
        layout().children.findIndex((r) => r.name === name) <
        layout().children.findIndex((r) => r.name === "Error");

    it("has /profile for any logged-in user and /orders for shoppers, both before the catch-all", () => {
        expect(child("Profile")).toMatchObject({ path: "profile", meta: { auth: true } });
        expect(child("Orders")).toMatchObject({ path: "orders", meta: { role: "shopper" } });
        expect(before("Profile") && before("Orders")).toBe(true);
    });

    it("sends a guest from /profile and /orders to Log in", async () => {
        expect((await goTo("/profile")).name).toBe("Login");
        expect((await goTo("/orders")).name).toBe("Login");
    });

    it("lets a shopper open /profile and /orders", async () => {
        for (const [path, name] of [
            ["/profile", "Profile"],
            ["/orders", "Orders"],
        ]) {
            const route = await goTo(path, { token: "T", details: shopperDetails });
            expect(route.name).toBe(name);
        }
    });

    it("lets an admin open /profile but sends them from /orders to Dashboard", async () => {
        expect((await goTo("/profile", { token: "T", details: adminDetails })).name).toBe(
            "Profile",
        );
        const route = await goTo("/orders", { token: "T", details: adminDetails });
        expect(route.name).toBe("Dashboard");
    });

    it("keeps the other protected paths as they were for guest, shopper and admin", async () => {
        const expected = {
            "/cart": ["Login", "Cart", "Dashboard"],
            "/dashboard": ["Login", "Home", "Dashboard"],
            "/admin": ["Login", "Home", "Dashboard"],
        };
        // Each visit is a fresh page load: no saved session carries over from the one before.
        const visit = async (path, options) => {
            localStorage.clear();
            setActivePinia(createPinia());
            return (await goTo(path, options)).name;
        };
        for (const [path, [guest, shopper, admin]] of Object.entries(expected)) {
            expect(await visit(path)).toBe(guest);
            expect(await visit(path, { token: "T", details: shopperDetails })).toBe(shopper);
            expect(await visit(path, { token: "T", details: adminDetails })).toBe(admin);
        }
    });
});
