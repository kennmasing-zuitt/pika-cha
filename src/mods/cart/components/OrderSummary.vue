<script setup>
    import { formatPrice } from "../../../lib/money.js";

    // count: total quantity. total: the server's totalPrice.
    defineProps({
        count: { type: Number, required: true },
        total: { type: Number, default: 0 },
    });
</script>

<template>
    <aside class="cm-cart-summary" aria-labelledby="cart-summary-title">
        <h2 id="cart-summary-title" class="label cm-cart-summary-title">Order summary</h2>
        <p class="cm-cart-summary-line">
            <span>Items</span>
            <span class="cm-cart-summary-value">{{ count }}</span>
        </p>
        <p class="cm-cart-summary-line cm-cart-summary-total">
            <span class="h-anton cm-cart-summary-total-label">Total</span>
            <span class="cm-cart-summary-total-value">{{ formatPrice(total) }}</span>
        </p>
    </aside>
</template>
