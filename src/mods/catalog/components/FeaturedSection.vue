<script setup>
    import { computed } from "vue";
    import { pickFeatured } from "../../../lib/featured.js";
    import ProductCard from "./ProductCard.vue";

    // The 3 newest active products (by createdOn) above the catalog grid. Hidden when there are none.
    const props = defineProps({
        products: { type: Array, required: true },
    });
    const featured = computed(() => pickFeatured(props.products));
</script>

<template>
    <section v-if="featured.length" class="cm-featured" aria-labelledby="featured-title">
        <h2 id="featured-title" class="h-anton cm-catalog-title">Featured</h2>
        <div class="cm-featured-grid">
            <ProductCard v-for="product in featured" :key="product._id" :product="product" />
        </div>
    </section>
</template>
