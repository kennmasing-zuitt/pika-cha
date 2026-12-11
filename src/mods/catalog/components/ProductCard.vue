<script setup>
    import { RouterLink } from "vue-router";
    import { formatPrice } from "../../../lib/money.js";
    import TinImage from "./TinImage.vue";

    defineProps({
        product: { type: Object, required: true },
    });
</script>

<template>
    <RouterLink
        class="cm-product-card"
        :to="{ name: 'Product', params: { productId: product._id } }"
    >
        <span class="cm-product-well"><TinImage :name="product.name" /></span>
        <h3 class="cm-product-name h-anton">{{ product.name }}</h3>
        <p class="cm-product-description">{{ product.description }}</p>
        <span class="cm-product-foot">
            <span class="cm-product-price">{{ formatPrice(product.price) }}</span>
            <!-- TODO(ECA-12): Kenneth confirms "View" (Figma, not in DESIGN.md → Copy). -->
            <span class="label cm-product-view">View <span aria-hidden="true">→</span></span>
        </span>
    </RouterLink>
</template>
