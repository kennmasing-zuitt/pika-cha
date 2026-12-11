<script setup>
    import { computed } from "vue";
    import { formatPrice } from "../../../lib/money.js";
    import TinImage from "../../catalog/components/TinImage.vue";

    // item: one server cart line. product: the GET /products/:id answer, null when that call
    // failed, undefined while it is still running.
    const props = defineProps({
        item: { type: Object, required: true },
        product: { type: Object, default: undefined },
    });

    // TODO(ECA-19): Kenneth confirms the copy "Unavailable".
    const name = computed(() =>
        props.product === null ? "Unavailable" : (props.product?.name ?? ""),
    );
</script>

<template>
    <li class="cm-cart-row">
        <span class="cm-product-well cm-cart-well"><TinImage :name="name" /></span>
        <div class="cm-cart-info">
            <h2 class="h-anton cm-cart-name">{{ name }}</h2>
            <p v-if="product" class="cm-cart-each">{{ formatPrice(product.price) }} each</p>
        </div>
        <div class="cm-qty cm-cart-qty" role="group" aria-label="Quantity">
            <span class="cm-qty-value">{{ item.quantity }}</span>
        </div>
        <p class="cm-cart-subtotal">{{ formatPrice(item.subtotal) }}</p>
    </li>
</template>
