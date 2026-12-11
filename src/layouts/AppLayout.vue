<script setup>
    import { useTemplateRef, watch } from "vue";
    import { RouterLink, RouterView, useRoute } from "vue-router";
    import ThemeToggle from "../components/ThemeToggle.vue";

    const route = useRoute();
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
                <span class="label origin-highlight">Uji · Kyoto</span>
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
                    <RouterLink class="nav-link" to="/">Home</RouterLink>
                    <RouterLink class="nav-link" :to="{ name: 'Login' }">Log in</RouterLink>
                    <RouterLink class="nav-link" :to="{ name: 'Register' }">Register</RouterLink>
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
            Matcha from Uji and Kyoto. Shipped worldwide.
        </div>
    </footer>
</template>
