<script setup>
    import { computed, nextTick, onMounted, reactive, ref, useTemplateRef } from "vue";
    import { RouterLink } from "vue-router";
    import { getProduct } from "../../catalog/catalog.api.js";
    import CartEmpty from "../components/CartEmpty.vue";
    import CartRow from "../components/CartRow.vue";
    import ClearCartDialog from "../components/ClearCartDialog.vue";
    import OrderPlaced from "../components/OrderPlaced.vue";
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

    // removed: name of the product just taken out, for the green banner. Cleared by the next change.
    const removed = ref("");
    const banner = useTemplateRef("banner");
    const title = useTemplateRef("title");

    async function change(productId, quantity) {
        removed.value = "";
        await cart.setQuantity(productId, quantity);
    }

    // The row disappears, so the focus goes to the banner, the empty heading or the page heading.
    // An Unavailable row has no product name: no banner, no new copy.
    async function remove(productId) {
        const name = products.get(productId)?.name ?? "";
        removed.value = "";
        const ok = await cart.remove(productId);
        if (!ok) return;
        if (name && !empty.value) removed.value = name;
        await nextTick();
        const target = empty.value
            ? document.querySelector(".cm-cart-empty-title")
            : (banner.value ?? title.value);
        target?.focus();
    }

    // Clear cart: the dialog asks first. On success the empty state takes the focus (the opener is
    // gone); on an error the dialog closes, the server message shows and the cart stays.
    const confirming = ref(false);

    function askClear() {
        if (cart.checkingOut) return;
        cart.clearError = "";
        confirming.value = true;
    }

    async function clearAll() {
        const ok = await cart.emptyCart();
        removed.value = "";
        confirming.value = false;
        if (!ok) return;
        await nextTick();
        document.querySelector(".cm-cart-empty-title")?.focus();
    }

    // Checkout: the store owns the request and the busy flag. The page only keeps what was placed (the
    // cart as it was when CHECK OUT was clicked, joined with the product names) to show it. It lives
    // as long as this page: leaving and coming back shows the cart again, now empty.
    const placed = ref(null);
    const placedView = useTemplateRef("placedView");

    async function checkOut() {
        const result = await cart.checkout();
        if (!result.ok) return;
        removed.value = "";
        placed.value = {
            lines: result.order.cartItems.map((item) => {
                const product = products.get(item.productId);
                return {
                    key: item._id ?? item.productId,
                    // TODO(ECA-19): Kenneth confirms the Unavailable wording.
                    name: product?.name ?? "Unavailable",
                    quantity: item.quantity,
                    subtotal: item.subtotal,
                };
            }),
            total: result.order.totalPrice,
        };
        await nextTick();
        placedView.value?.focus();
    }

    // A failed load shows the server message; with no cart ever loaded there is nothing else to show.
    const failed = computed(() => cart.error && !cart.cart);
    const showError = computed(() => cart.loaded && Boolean(cart.error));
    const loading = computed(() => !cart.loaded || cart.loading);
</script>

<template>
    <section class="cm-cart-page" :aria-busy="loading">
        <OrderPlaced v-if="placed" ref="placedView" :lines="placed.lines" :total="placed.total" />
        <template v-else>
            <div class="cm-cart-head">
                <h1 ref="title" class="h-anton cm-cart-title" tabindex="-1">Your cart</h1>
                <RouterLink v-if="!empty" class="label cm-back cm-cart-keep" to="/">
                    <span aria-hidden="true">←</span> Keep shopping
                </RouterLink>
            </div>
            <p v-if="showError" class="cm-error" role="alert">{{ cart.error }}</p>
            <p v-if="cart.clearError" class="cm-error" role="alert">{{ cart.clearError }}</p>
            <p v-if="cart.checkoutError" class="cm-error" role="alert">{{ cart.checkoutError }}</p>
            <template v-if="cart.loaded && !failed">
                <CartEmpty v-if="empty" />
                <template v-else>
                    <p
                        v-if="removed"
                        ref="banner"
                        class="cm-alert cm-alert-success cm-removed"
                        role="status"
                        tabindex="-1"
                    >
                        <i class="bi bi-check-circle" aria-hidden="true"></i>
                        {{ removed }} removed from your cart.
                    </p>
                    <div class="cm-cart-layout">
                        <div class="cm-cart-main">
                            <ul class="cm-cart-list">
                                <CartRow
                                    v-for="item in items"
                                    :key="item._id ?? item.productId"
                                    :item="item"
                                    :product="products.get(item.productId)"
                                    :busy="
                                        Boolean(cart.updating) || cart.clearing || cart.checkingOut
                                    "
                                    :error="cart.rowErrors[item.productId] ?? ''"
                                    @change="change"
                                    @remove="remove"
                                />
                            </ul>
                        </div>
                        <OrderSummary
                            :count="cart.count"
                            :total="cart.cart?.totalPrice ?? 0"
                            :busy="Boolean(cart.updating) || cart.clearing || cart.checkingOut"
                            :checking-out="cart.checkingOut"
                            @clear="askClear"
                            @checkout="checkOut"
                        />
                    </div>
                </template>
            </template>
            <ClearCartDialog
                :open="confirming"
                :count="cart.count"
                :busy="cart.clearing"
                @close="confirming = false"
                @confirm="clearAll"
            />
        </template>
    </section>
</template>
