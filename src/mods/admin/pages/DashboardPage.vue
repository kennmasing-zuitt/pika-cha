<script setup>
    import { computed } from "vue";
    import { useRoute } from "vue-router";
    import OrdersView from "../components/OrdersView.vue";
    import UsersView from "../components/UsersView.vue";
    import AdminPage from "./AdminPage.vue";

    // One route, three views, picked by `?view=orders|users` (nothing or anything else = Products). The
    // DASHBOARD menu in the nav bar switches them; there are no tabs on the page.
    const route = useRoute();
    const view = computed(() => {
        const wanted = [route.query.view].flat()[0];
        return wanted === "orders" || wanted === "users" ? wanted : "products";
    });
</script>

<template>
    <AdminPage v-if="view === 'products'" />
    <section v-else class="cm-admin">
        <h1 class="h-anton cm-admin-title cm-admin-head">
            {{ view === "orders" ? "Orders" : "Users" }}
        </h1>
        <OrdersView v-if="view === 'orders'" />
        <UsersView v-else />
    </section>
</template>
