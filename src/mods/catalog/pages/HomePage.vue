<script setup>
    import { onMounted, ref } from "vue";
    import heroBowl from "../../../assets/hero-bowl-light.jpg";
    import { messageOf } from "../../../lib/apiError.js";
    import { listActive } from "../catalog.api.js";
    import FeaturedSection from "../components/FeaturedSection.vue";
    import ProductCard from "../components/ProductCard.vue";

    const products = ref([]);
    const loading = ref(true);
    const error = ref("");

    onMounted(async () => {
        try {
            // The server already answers only active products; this keeps an archived one out regardless.
            products.value = (await listActive()).filter((p) => p.isActive !== false);
        } catch (err) {
            error.value = messageOf(err);
        } finally {
            loading.value = false;
        }
    });
</script>

<template>
    <section class="hero-band cm-hero">
        <div class="cm-hero-copy">
            <h1 class="display">MATCHA</h1>
            <p class="cm-hero-tagline">Stone-ground, one bowl at a time.</p>
        </div>
        <img class="cm-hero-bowl" :src="heroBowl" alt="" />
    </section>
    <FeaturedSection v-if="!error" :products="products" />
    <section class="cm-catalog" :aria-busy="loading">
        <h2 class="h-anton cm-catalog-title">Shop all</h2>
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <div v-else-if="products.length" class="cm-product-grid">
            <ProductCard v-for="product in products" :key="product._id" :product="product" />
        </div>
    </section>
</template>
