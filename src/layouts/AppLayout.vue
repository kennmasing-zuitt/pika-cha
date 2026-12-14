<script setup>
    import { Offcanvas } from "bootstrap";
    import { computed, useTemplateRef, watch } from "vue";
    import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
    import ThemeToggle from "../components/ThemeToggle.vue";
    import { useAuthStore } from "../mods/auth/auth.store.js";
    import { useCartStore } from "../mods/cart/cart.store.js";
    import DashboardMenu from "./DashboardMenu.vue";

    const route = useRoute();
    const router = useRouter();
    const auth = useAuthStore();
    const cart = useCartStore();

    // Links per role, one list for the navbar row and the drawer. Shop is the catalog (Home for now). Log out is a
    // button, rendered after these. Orders is the shopper's history; an admin's orders live in the Dashboard menu.
    const links = computed(() => {
        const shop = { text: "Shop", to: "/" };
        // The admin's Dashboard is a menu (Products, Orders, Users), not a single link.
        const profile = { text: "Profile", to: "/profile" };
        if (auth.role === "admin")
            return [shop, { text: "Dashboard", to: "/dashboard", menu: true }, profile];
        if (auth.role === "shopper") {
            return [
                shop,
                { text: "Cart", to: "/cart" },
                { text: "Orders", to: "/orders" },
                profile,
            ];
        }
        return [shop, { text: "Log in", to: "/login" }, { text: "Register", to: "/register" }];
    });

    async function logout() {
        auth.logout();
        await router.push({ name: "Login" });
    }

    // Below 768px the links live in a right-side drawer (Bootstrap offcanvas); from 768px up
    // Bootstrap makes the same element a static, inline row. A route change closes the drawer.
    const menu = useTemplateRef("menu");

    watch(
        () => route.fullPath,
        () => {
            if (menu.value) Offcanvas.getInstance(menu.value)?.hide();
        },
    );
</script>

<template>
    <nav class="navbar navbar-expand-md cm-nav" aria-label="Main">
        <div class="container-max cm-nav-inner">
            <RouterLink class="navbar-brand cm-brand" to="/">
                <span class="cm-brand-name">Pika Cha</span>
                <span class="cm-brand-mark" aria-hidden="true">抹茶</span>
            </RouterLink>
            <RouterLink
                v-if="auth.role === 'shopper'"
                class="cm-cart-link d-md-none"
                to="/cart"
                aria-label="Cart"
            >
                <i class="bi bi-cart" aria-hidden="true"></i
                ><span v-if="cart.count > 0" class="cm-cart-count">{{ cart.count }}</span>
            </RouterLink>
            <button
                class="navbar-toggler cm-menu-btn"
                type="button"
                data-bs-toggle="offcanvas"
                data-bs-target="#main-nav"
                aria-controls="main-nav"
                aria-label="Open menu"
            >
                <i class="bi bi-list" aria-hidden="true"></i>
            </button>
            <div
                id="main-nav"
                ref="menu"
                class="offcanvas offcanvas-end cm-drawer"
                tabindex="-1"
                aria-label="Main"
            >
                <div class="offcanvas-header d-md-none">
                    <button
                        class="cm-menu-btn"
                        type="button"
                        data-bs-dismiss="offcanvas"
                        aria-label="Close menu"
                    >
                        <i class="bi bi-list" aria-hidden="true"></i>
                    </button>
                </div>
                <div class="offcanvas-body justify-content-md-end">
                    <div class="navbar-nav">
                        <template v-for="link in links" :key="link.to">
                            <DashboardMenu v-if="link.menu" />
                            <RouterLink v-else class="nav-link" :to="link.to"
                                >{{ link.text
                                }}<span
                                    v-if="link.to === '/cart' && cart.count > 0"
                                    class="cm-cart-count"
                                    >{{ cart.count }}</span
                                ></RouterLink
                            >
                        </template>
                        <button
                            v-if="auth.isLoggedIn"
                            type="button"
                            class="nav-link"
                            @click="logout"
                        >
                            Log out
                        </button>
                    </div>
                    <ThemeToggle />
                </div>
            </div>
        </div>
    </nav>
    <div class="container-max">
        <main class="page"><RouterView /></main>
    </div>
    <footer class="cm-footer">
        <div class="container-max cm-footer-inner">
            <div class="cm-footer-start">
                <span class="cm-footer-brand">Pika Cha</span>
                <p class="cm-footer-line">Matcha from Uji and Kyoto. Shipped worldwide.</p>
            </div>
            <div class="cm-footer-end">
                <span class="cm-footer-kanji" aria-hidden="true">一期一会</span>
                <p class="label cm-footer-copy">© 2026 PIKA CHA</p>
            </div>
        </div>
    </footer>
</template>
