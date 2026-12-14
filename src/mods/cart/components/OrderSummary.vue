<script setup>
    import { formatPrice } from "../../../lib/money.js";
    import { BLOCKED_COPY } from "../../../lib/supply.js";

    // count: total quantity. total: the server's totalPrice. busy: a cart request is running.
    // checkingOut: the checkout request is running (CHECK OUT stays disabled until it ends).
    // blocked: a line cannot be bought (inactive or unloadable product): CHECK OUT is held with a line above it.
    // unknown: a line's product could not be loaded, so Items and TOTAL show "—" instead of numbers.
    defineProps({
        count: { type: Number, required: true },
        total: { type: Number, default: 0 },
        busy: { type: Boolean, default: false },
        checkingOut: { type: Boolean, default: false },
        blocked: { type: Boolean, default: false },
        unknown: { type: Boolean, default: false },
    });
    defineEmits(["clear", "checkout"]);
</script>

<template>
    <aside class="cm-cart-summary" aria-labelledby="cart-summary-title">
        <h2 id="cart-summary-title" class="label cm-cart-summary-title">Order summary</h2>
        <p class="cm-cart-summary-line">
            <span>Items</span>
            <span class="cm-cart-summary-value">{{ unknown ? "—" : count }}</span>
        </p>
        <p class="cm-cart-summary-line cm-cart-summary-total">
            <span class="h-anton cm-cart-summary-total-label">Total</span>
            <span class="cm-cart-summary-total-value">{{
                unknown ? "—" : formatPrice(total)
            }}</span>
        </p>
        <p v-if="count > 0 && blocked" class="cm-error cm-cart-blocked" role="status">
            {{ BLOCKED_COPY }}
        </p>
        <button
            v-if="count > 0"
            class="btn btn-primary cm-cart-checkout"
            type="button"
            :disabled="busy || checkingOut || blocked"
            :aria-busy="checkingOut"
            @click="$emit('checkout')"
        >
            Check out
        </button>
        <button
            v-if="count > 0"
            class="label cm-cart-clear"
            type="button"
            :disabled="busy"
            @click="$emit('clear')"
        >
            Clear cart
        </button>
    </aside>
</template>
