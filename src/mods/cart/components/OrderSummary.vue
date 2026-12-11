<script setup>
    defineProps({
        count: { type: Number, required: true },
    });
</script>

<template>
    <aside class="cm-cart-summary" aria-labelledby="cart-summary-title">
        <h2 id="cart-summary-title" class="label cm-cart-summary-title">Order summary</h2>
        <p class="cm-cart-summary-line">
            <span>Items</span>
            <span class="cm-cart-summary-value">{{ count }}</span>
        </p>
    </aside>
</template>
