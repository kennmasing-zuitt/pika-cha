<script setup>
    import { useTemplateRef } from "vue";
    import { RouterLink } from "vue-router";
    import badge from "../../../assets/order-placed-badge-export.png";
    import { formatPrice } from "../../../lib/money.js";

    // lines: [{ key, name, quantity, subtotal }] and total: the cart as it was when CHECK OUT was clicked.
    defineProps({
        lines: { type: Array, required: true },
        total: { type: Number, default: 0 },
    });

    const title = useTemplateRef("title");
    defineExpose({ focus: () => title.value?.focus() });
</script>

<template>
    <div class="cm-order-placed">
        <img class="cm-order-placed-badge" :src="badge" alt="" />
        <div class="cm-order-placed-body">
            <h1 ref="title" class="h-anton cm-order-placed-title" tabindex="-1">Order placed</h1>
            <p class="cm-order-placed-text">Thank you. Your matcha is on its way.</p>
            <div class="cm-order-placed-card">
                <ul class="cm-order-placed-lines">
                    <li v-for="line in lines" :key="line.key" class="cm-order-placed-line">
                        <span class="cm-order-placed-name"
                            >{{ line.name }} × {{ line.quantity }}</span
                        >
                        <span class="cm-order-placed-amount">{{ formatPrice(line.subtotal) }}</span>
                    </li>
                </ul>
                <p class="cm-order-placed-total">
                    <span class="label">Total</span>
                    <span class="cm-order-placed-total-value">{{ formatPrice(total) }}</span>
                </p>
            </div>
            <RouterLink class="btn btn-primary cm-order-placed-keep" to="/"
                >Keep shopping</RouterLink
            >
        </div>
    </div>
</template>
