<script setup>
    import { onMounted, ref } from "vue";
    import { messageOf } from "../../../lib/apiError.js";
    import { listActive } from "../catalog.api.js";

    const products = ref([]);
    const loading = ref(true);
    const error = ref("");

    onMounted(async () => {
        try {
            products.value = await listActive();
        } catch (err) {
            error.value = messageOf(err);
        } finally {
            loading.value = false;
        }
    });
</script>

<template>
    <section class="hero-band">
        <h1 class="display">Stone-ground, one bowl at a time.</h1>
    </section>
    <section class="cm-section" :aria-busy="loading">
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <ul v-else-if="products.length" class="list-unstyled">
            <li v-for="product in products" :key="product._id">{{ product.name }}</li>
        </ul>
    </section>
</template>
