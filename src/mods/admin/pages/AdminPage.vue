<script setup>
    import { onMounted, ref } from "vue";
    import { useRouter } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import { listAll } from "../admin.api.js";
    import ProductTable from "../components/ProductTable.vue";

    const router = useRouter();
    const products = ref([]);
    const loading = ref(true);
    const error = ref("");

    onMounted(async () => {
        try {
            products.value = await listAll();
        } catch (err) {
            // A 403 means this account is not an admin (the server decides): go to the shop.
            if (err?.response?.status === 403) {
                await router.replace({ name: "Home" });
                return;
            }
            error.value = messageOf(err);
        } finally {
            loading.value = false;
        }
    });
</script>

<template>
    <section class="cm-admin" :aria-busy="loading">
        <h1 class="h-anton cm-admin-title">Products</h1>
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <ProductTable v-else-if="!loading" :products="products" />
    </section>
</template>
