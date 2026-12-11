import { createRouter, createWebHistory } from "vue-router";
import ErrorPage from "../components/ErrorPage.vue";
import AppLayout from "../layouts/AppLayout.vue";
import AdminPage from "../mods/admin/pages/AdminPage.vue";
import { useAuthStore } from "../mods/auth/auth.store.js";
import LoginPage from "../mods/auth/pages/LoginPage.vue";
import RegisterPage from "../mods/auth/pages/RegisterPage.vue";
import HomePage from "../mods/catalog/pages/HomePage.vue";
import ProductPage from "../mods/catalog/pages/ProductPage.vue";

export const routes = [
    {
        path: "/",
        component: AppLayout,
        children: [
            { path: "", name: "Home", component: HomePage },
            { path: "products/:productId", name: "Product", component: ProductPage },
            { path: "register", name: "Register", component: RegisterPage },
            { path: "login", name: "Login", component: LoginPage },
            // TODO(ECA-14): real dashboard (S71); for now a heading behind the admin-only guard.
            { path: "admin", name: "Admin", component: AdminPage, meta: { role: "admin" } },
            { path: ":pathMatch(.*)*", name: "Error", component: ErrorPage },
        ],
    },
];

// Loads the saved session once, then keeps non-admins off routes marked `meta.role: "admin"`:
// a guest goes to Log in, a shopper to Home.
export function installGuards(router) {
    router.beforeEach(async (to) => {
        const auth = useAuthStore();
        await auth.restore();
        if (to.meta.role === "admin" && !auth.isAdmin) {
            return { name: auth.isLoggedIn ? "Home" : "Login" };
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
