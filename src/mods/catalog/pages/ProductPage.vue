<script setup>
    import { computed, ref, watch } from "vue";
    import { RouterLink, useRoute } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import StatusTag from "../../../components/StatusTag.vue";
    import { formatPrice } from "../../../lib/money.js";
    import { unavailableTag } from "../../../lib/supply.js";
    import { useAuthStore } from "../../auth/auth.store.js";
    import { getProduct } from "../catalog.api.js";
    import AddToCart from "../../cart/components/AddToCart.vue";
    import TinImage from "../components/TinImage.vue";

    const route = useRoute();
    const auth = useAuthStore();

    const product = ref(null);
    const loading = ref(true);
    const error = ref("");
    // "Out of stock" / "Discontinued" / "Not for sale right now" when the server says isActive is false.
    const tag = computed(() => unavailableTag(product.value));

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
        <RouterLink class="label cm-back" :to="{ name: 'Home' }">
            <span aria-hidden="true">←</span> Back to shop
        </RouterLink>
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <div v-else-if="product" class="cm-product-detail">
            <div class="cm-product-well cm-product-well-large">
                <TinImage :name="product.name" />
            </div>
            <div class="cm-product-info">
                <h1 class="h-anton cm-product-title">{{ product.name }}</h1>
                <p class="cm-product-description">{{ product.description }}</p>
                <p class="price cm-product-price">{{ formatPrice(product.price) }}</p>
                <StatusTag v-if="tag && auth.role !== 'admin'" :text="tag" />
                <AddToCart
                    v-else-if="auth.role === 'shopper'"
                    :key="product._id"
                    :product="product"
                />
                <div v-else-if="auth.role === 'guest'" class="cm-guest-block">
                    <RouterLink class="btn btn-primary" :to="{ name: 'Login' }">Log in</RouterLink>
                    <p class="text-muted-cm">You need an account to add to cart.</p>
                </div>
            </div>
        </div>
    </section>
</template>
