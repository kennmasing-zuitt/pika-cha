<script setup>
    import { ref, watch } from "vue";
    import { RouterLink, useRoute } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import { formatPrice } from "../../../lib/money.js";
    import { useAuthStore } from "../../auth/auth.store.js";
    import { getProduct } from "../catalog.api.js";
    import TinImage from "../components/TinImage.vue";

    const route = useRoute();
    const auth = useAuthStore();

    const product = ref(null);
    const loading = ref(true);
    const error = ref("");

    // The newest request wins: a slow answer for an earlier id is dropped.
    let latest = 0;
    watch(
        () => route.params.productId,
        async (id) => {
            const mine = ++latest;
            loading.value = true;
            error.value = "";
            product.value = null;
            try {
                const found = await getProduct(id);
                if (mine === latest) product.value = found;
            } catch (err) {
                if (mine === latest) error.value = messageOf(err);
            } finally {
                if (mine === latest) loading.value = false;
            }
        },
        { immediate: true },
    );
</script>

<template>
    <section class="cm-product-page" :aria-busy="loading">
        <!-- TODO(ECA-12): Kenneth confirms "Back to shop" (Figma, not in DESIGN.md → Copy). -->
        <RouterLink class="label cm-back" :to="{ name: 'Home' }">
            <span aria-hidden="true">←</span> Back to shop
        </RouterLink>
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <div v-else-if="product" class="cm-product-detail">
            <div class="cm-product-well cm-product-well-large"><TinImage /></div>
            <div class="cm-product-info">
                <h1 class="h-anton cm-product-title">{{ product.name }}</h1>
                <p class="cm-product-description">{{ product.description }}</p>
                <p class="price cm-product-price">{{ formatPrice(product.price) }}</p>
                <!-- TODO(S72-01): Add to cart for shoppers. Admins never get a cart. -->
                <div v-if="auth.role === 'guest'" class="cm-guest-block">
                    <!-- TODO(ECA-12): Kenneth confirms "Log in" (Jira: a Log in button; Figma: "Log in to buy"). -->
                    <RouterLink class="btn btn-primary" :to="{ name: 'Login' }">Log in</RouterLink>
                    <p class="text-muted-cm">You need an account to add to cart.</p>
                </div>
            </div>
        </div>
    </section>
</template>
