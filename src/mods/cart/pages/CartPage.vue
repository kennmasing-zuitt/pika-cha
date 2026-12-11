<script setup>
    import { computed, onMounted, reactive } from "vue";
    import { RouterLink } from "vue-router";
    import { getProduct } from "../../catalog/catalog.api.js";
    import CartEmpty from "../components/CartEmpty.vue";
    import CartRow from "../components/CartRow.vue";
    import OrderSummary from "../components/OrderSummary.vue";
    import { useCartStore } from "../cart.store.js";

    const cart = useCartStore();

    const items = computed(() => cart.cart?.cartItems ?? []);
    const empty = computed(() => items.value.length === 0);

    // productId -> product object, or null when its call failed. A missing key = still loading.
    const products = reactive(new Map());
    const requested = new Set();

    function fetchProducts() {
        for (const { productId } of items.value) {
            if (requested.has(productId)) continue;
            requested.add(productId);
            getProduct(productId)
                .then((product) => products.set(productId, product))
                .catch(() => products.set(productId, null));
        }
    }

    onMounted(async () => {
        await cart.load();
        fetchProducts();
    });

    // A failed load shows the server message; with no cart ever loaded there is nothing else to show.
    const failed = computed(() => cart.error && !cart.cart);
    const showError = computed(() => cart.loaded && Boolean(cart.error));
    const loading = computed(() => !cart.loaded || cart.loading);
</script>

<template>
    <section class="cm-cart-page" :aria-busy="loading">
        <div class="cm-cart-head">
            <h1 class="h-anton cm-cart-title">Your cart</h1>
            <RouterLink v-if="!empty" class="label cm-back cm-cart-keep" to="/">
                <span aria-hidden="true">←</span> Keep shopping
            </RouterLink>
        </div>
        <p v-if="showError" class="cm-error" role="alert">{{ cart.error }}</p>
        <template v-if="cart.loaded && !failed">
            <CartEmpty v-if="empty" />
            <div v-else class="cm-cart-layout">
                <ul class="cm-cart-list">
                    <CartRow
                        v-for="item in items"
                        :key="item._id ?? item.productId"
                        :item="item"
                        :product="products.get(item.productId)"
                        :busy="Boolean(cart.updating)"
                        :error="cart.rowErrors[item.productId] ?? ''"
                        @change="cart.setQuantity"
                    />
                </ul>
                <OrderSummary :count="cart.count" :total="cart.cart?.totalPrice ?? 0" />
            </div>
        </template>
    </section>
</template>
