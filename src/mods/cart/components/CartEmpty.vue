<script setup>
    import { RouterLink } from "vue-router";
    import bowl from "../../../assets/hero-bowl-light.jpg";
</script>

<template>
    <div class="cm-cart-empty">
        <img class="cm-cart-empty-bowl" :src="bowl" alt="" />
        <h2 class="h-anton cm-cart-empty-title" tabindex="-1">Nothing in the bowl yet</h2>
        <p class="cm-cart-empty-text">Your cart is empty.</p>
        <RouterLink class="btn btn-primary" to="/">Keep shopping</RouterLink>
    </div>
</template>
