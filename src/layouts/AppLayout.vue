<script setup>
    import { computed, useTemplateRef, watch } from "vue";
    import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
    import ThemeToggle from "../components/ThemeToggle.vue";
    import { useAuthStore } from "../mods/auth/auth.store.js";
    import { useCartStore } from "../mods/cart/cart.store.js";

    const route = useRoute();
    const router = useRouter();
    const auth = useAuthStore();
    const cart = useCartStore();

    // Links per role. Shop is the catalog (Home for now). Log out is a button, rendered after these.
    // /cart lands on the 404 page until ECA-19 adds the page.
    const links = computed(() => {
        const shop = { text: "Shop", to: "/" };
        if (auth.role === "admin") return [shop, { text: "Dashboard", to: "/admin" }];
        if (auth.role === "shopper") return [shop, { text: "Cart", to: "/cart" }];
        return [shop, { text: "Log in", to: "/login" }, { text: "Register", to: "/register" }];
    });

    async function logout() {
        auth.logout();
        await router.push({ name: "Login" });
    }
    const menu = useTemplateRef("menu");
    const toggler = useTemplateRef("toggler");

    watch(
        () => route.fullPath,
        () => {
            if (menu.value?.classList.contains("show")) toggler.value.click();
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
            <button
                ref="toggler"
                class="navbar-toggler"
                type="button"
                data-bs-toggle="collapse"
                data-bs-target="#main-nav"
                aria-controls="main-nav"
                aria-expanded="false"
                aria-label="Toggle navigation"
            >
                <span class="navbar-toggler-icon"></span>
            </button>
            <div id="main-nav" ref="menu" class="collapse navbar-collapse justify-content-end">
                <div class="navbar-nav">
                    <RouterLink v-for="link in links" :key="link.to" class="nav-link" :to="link.to"
                        >{{ link.text
                        }}<span
                            v-if="link.to === '/cart' && cart.count > 0"
                            class="cm-cart-count"
                            >{{ cart.count }}</span
                        ></RouterLink
                    >
                    <button v-if="auth.isLoggedIn" type="button" class="nav-link" @click="logout">
                        Log out
                    </button>
                </div>
            </div>
            <ThemeToggle />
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
