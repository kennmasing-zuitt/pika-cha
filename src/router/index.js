import { createRouter, createWebHistory } from "vue-router";
import ErrorPage from "../components/ErrorPage.vue";
import AppLayout from "../layouts/AppLayout.vue";
import DashboardPage from "../mods/admin/pages/DashboardPage.vue";
import { useAuthStore } from "../mods/auth/auth.store.js";
import LoginPage from "../mods/auth/pages/LoginPage.vue";
import ProfilePage from "../mods/auth/pages/ProfilePage.vue";
import RegisterPage from "../mods/auth/pages/RegisterPage.vue";
import CartPage from "../mods/cart/pages/CartPage.vue";
import HomePage from "../mods/catalog/pages/HomePage.vue";
import ProductPage from "../mods/catalog/pages/ProductPage.vue";
import OrdersPage from "../mods/orders/pages/OrdersPage.vue";

export const routes = [
    {
        path: "/",
        component: AppLayout,
        children: [
            { path: "", name: "Home", component: HomePage },
            { path: "products/:productId", name: "Product", component: ProductPage },
            {
                path: "register",
                name: "Register",
                component: RegisterPage,
                meta: { guestOnly: true },
            },
            { path: "login", name: "Login", component: LoginPage, meta: { guestOnly: true } },
            {
                path: "dashboard",
                name: "Dashboard",
                component: DashboardPage,
                meta: { role: "admin" },
            },
            { path: "admin", redirect: { name: "Dashboard" } },
            { path: "cart", name: "Cart", component: CartPage, meta: { role: "shopper" } },
            { path: "orders", name: "Orders", component: OrdersPage, meta: { role: "shopper" } },
            { path: "profile", name: "Profile", component: ProfilePage, meta: { auth: true } },
            { path: ":pathMatch(.*)*", name: "Error", component: ErrorPage },
        ],
    },
];

// Loads the saved session once, then keeps users off routes marked with another `meta.role`:
// a guest goes to Log in, a shopper on an admin route to Home, an admin on a shopper route to Dashboard.
// Routes marked `meta.auth` (Profile) are open to any logged-in user; a guest goes to Log in.
// Routes marked `meta.guestOnly` (Log in, Register) send a logged-in user away: shopper to Home, admin to Dashboard.
// `/admin` redirects to `/dashboard` before the guard runs, so it follows the same rules.
export function installGuards(router) {
    router.beforeEach(async (to) => {
        const auth = useAuthStore();
        await auth.restore();
        if (to.meta.guestOnly && auth.role !== "guest") {
            return { name: auth.role === "admin" ? "Dashboard" : "Home" };
        }
        if (to.meta.auth && auth.role === "guest") return { name: "Login" };
        const wanted = to.meta.role;
        if (wanted && auth.role !== wanted) {
            if (auth.role === "guest") return { name: "Login" };
            return { name: auth.role === "admin" ? "Dashboard" : "Home" };
        }
        return true;
    });
    return router;
}

export const router = installGuards(
    createRouter({
        history: createWebHistory(),
        routes,
    }),
);
