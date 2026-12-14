<script setup>
    import { onMounted, ref } from "vue";
    import { RouterLink } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import { formatOrderDate } from "../../../lib/date.js";
    import { formatPrice } from "../../../lib/money.js";
    import { shapeMyOrders } from "../../../lib/orders.js";
    import { getProduct } from "../../catalog/catalog.api.js";
    import { getMyOrders } from "../orders.api.js";

    // The signed-in shopper's orders, newest first. Order lines hold product ids only, so each distinct
    // product is asked once (GET /products/:id; it also answers for inactive products). A product that
    // fails to load shows "Couldn't load this item" on its lines.
    const orders = ref([]);
    const loading = ref(true);
    const error = ref("");

    onMounted(async () => {
        try {
            const raw = await getMyOrders();
            const ids = [
                ...new Set(raw.flatMap((o) => (o.productsOrdered ?? []).map((i) => i.productId))),
            ];
            const answers = await Promise.allSettled(ids.map((id) => getProduct(id)));
            const byId = new Map();
            answers.forEach((answer, index) => {
                if (answer.status === "fulfilled") byId.set(ids[index], answer.value);
            });
            orders.value = shapeMyOrders(raw, byId);
        } catch (err) {
            error.value = messageOf(err);
        } finally {
            loading.value = false;
        }
    });
</script>

<template>
    <section class="cm-account" :aria-busy="loading">
        <h1 class="h-anton cm-account-title">Order history</h1>
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <div v-else-if="!loading && orders.length === 0" class="cm-card cm-account-empty">
            <p class="cm-empty">No orders yet.</p>
            <RouterLink class="btn btn-primary" to="/">Keep shopping</RouterLink>
        </div>
        <ul v-else-if="orders.length" class="cm-account-orders">
            <li v-for="order in orders" :key="order.id">
                <article class="cm-card cm-order">
                    <h2 class="cm-order-date">{{ formatOrderDate(order.orderedOn) }}</h2>
                    <ul class="cm-order-items">
                        <li v-for="(item, index) in order.items" :key="index">
                            <template v-if="item.name"
                                >{{ item.name }} × {{ item.quantity }}</template
                            >
                            <template v-else
                                >Couldn't load this item × {{ item.quantity }}</template
                            >
                        </li>
                    </ul>
                    <p class="cm-order-total">
                        <span class="label">Total</span>
                        <span class="cm-order-amount">{{ formatPrice(order.totalPrice) }}</span>
                    </p>
                </article>
            </li>
        </ul>
    </section>
</template>
