import { createRouter, createWebHistory } from "vue-router";
import ErrorPage from "../components/ErrorPage.vue";
import AppLayout from "../layouts/AppLayout.vue";
import AdminPage from "../mods/admin/pages/AdminPage.vue";
import { useAuthStore } from "../mods/auth/auth.store.js";
import LoginPage from "../mods/auth/pages/LoginPage.vue";
import RegisterPage from "../mods/auth/pages/RegisterPage.vue";
import CartPage from "../mods/cart/pages/CartPage.vue";
import HomePage from "../mods/catalog/pages/HomePage.vue";
import ProductPage from "../mods/catalog/pages/ProductPage.vue";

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
            { path: "admin", name: "Admin", component: AdminPage, meta: { role: "admin" } },
            { path: "cart", name: "Cart", component: CartPage, meta: { role: "shopper" } },
            { path: ":pathMatch(.*)*", name: "Error", component: ErrorPage },
        ],
    },
];

// Loads the saved session once, then keeps users off routes marked with another `meta.role`:
// a guest goes to Log in, a shopper on an admin route to Home, an admin on a shopper route to Admin.
// Routes marked `meta.guestOnly` (Log in, Register) send a logged-in user away: shopper to Home, admin to Admin.
export function installGuards(router) {
    router.beforeEach(async (to) => {
        const auth = useAuthStore();
        await auth.restore();
        if (to.meta.guestOnly && auth.role !== "guest") {
            return { name: auth.role === "admin" ? "Admin" : "Home" };
        }
        const wanted = to.meta.role;
        if (wanted && auth.role !== wanted) {
            if (auth.role === "guest") return { name: "Login" };
            return { name: auth.role === "admin" ? "Admin" : "Home" };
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
