<script setup>
    import { computed, onMounted, ref } from "vue";
    import { useRouter } from "vue-router";
    import { formatOrderDate } from "../../../lib/date.js";
    import { messageOf } from "../../../lib/apiError.js";
    import { formatPrice } from "../../../lib/money.js";
    import { groupOrdersByUser } from "../../../lib/orders.js";
    import { listAll, listOrders } from "../admin.api.js";

    // Orders grouped by the e-mail of who placed them (GET /orders/all-orders), names from GET /products/all.
    const router = useRouter();
    const groups = ref([]);
    const loading = ref(true);
    const error = ref("");

    onMounted(async () => {
        try {
            const [{ orders }, products] = await Promise.all([listOrders(), listAll()]);
            const byId = new Map(products.map((product) => [product._id, product]));
            groups.value = groupOrdersByUser(orders, byId);
        } catch (err) {
            // A 403 means this account is not an admin (the server decides): go to the shop.
            if (err?.response?.status === 403) {
                await router.replace({ name: "Home" });
                return;
            }
            error.value = messageOf(err);
        } finally {
            loading.value = false;
        }
    });

    const empty = computed(() => !loading.value && !error.value && groups.value.length === 0);
</script>

<template>
    <div class="cm-orders" :aria-busy="loading">
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <!-- TODO(ECA-34): Kenneth confirms the empty line. -->
        <p v-else-if="empty" class="cm-empty">No orders yet.</p>
        <article
            v-for="group in groups"
            :key="group.email ?? 'unknown'"
            class="cm-card cm-order-group"
        >
            <!-- TODO(ECA-34): Kenneth confirms "Unknown user" (an order whose user no longer exists). -->
            <h2 class="cm-order-email">{{ group.email ?? "Unknown user" }}</h2>
            <p v-if="group.name" class="cm-order-name">{{ group.name }}</p>
            <section v-for="order in group.orders" :key="order.id" class="cm-order">
                <h3 class="cm-order-date">{{ formatOrderDate(order.orderedOn) }}</h3>
                <ul class="cm-order-items">
                    <li v-for="(item, index) in order.items" :key="index">
                        <template v-if="item.name">{{ item.name }} × {{ item.quantity }}</template>
                        <template v-else>Couldn't load this item × {{ item.quantity }}</template>
                    </li>
                </ul>
                <p class="cm-order-total">
                    <span class="label">Total</span>
                    <span class="cm-order-amount">{{ formatPrice(order.totalPrice) }}</span>
                </p>
            </section>
        </article>
    </div>
</template>
