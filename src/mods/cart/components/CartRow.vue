<script setup>
    import { computed, nextTick, useTemplateRef, watch } from "vue";
    import { formatPrice } from "../../../lib/money.js";
    import TinImage from "../../catalog/components/TinImage.vue";
    import QuantityStepper from "./QuantityStepper.vue";

    // item: one server cart line. product: the GET /products/:id answer, null when that call
    // failed, undefined while it is still running. busy: a quantity or remove request is running (any row).
    // error: the server message of this line's last failed change.
    const props = defineProps({
        item: { type: Object, required: true },
        product: { type: Object, default: undefined },
        busy: { type: Boolean, default: false },
        error: { type: String, default: "" },
    });
    const emit = defineEmits(["change", "remove"]);

    // TODO(ECA-19): Kenneth confirms the copy "Unavailable".
    const name = computed(() =>
        props.product === null ? "Unavailable" : (props.product?.name ?? ""),
    );

    const stepper = useTemplateRef("stepper");
    // Set when one of this row's buttons was clicked; the answer gives the focus back to it.
    let used = null;

    function change(next) {
        used = next < props.item.quantity ? "minus" : "plus";
        emit("change", props.item.productId, next);
    }

    // A disabled button drops focus: when the request ends, return it to the button that was used.
    watch(
        () => props.busy,
        async (busy) => {
            if (busy || !used) return;
            const which = used;
            used = null;
            await nextTick();
            stepper.value?.focus(which);
        },
    );
</script>

<template>
    <li class="cm-cart-row">
        <span class="cm-product-well cm-cart-well"><TinImage :name="name" /></span>
        <div class="cm-cart-info">
            <h2 class="h-anton cm-cart-name">{{ name }}</h2>
            <p v-if="product" class="cm-cart-each">{{ formatPrice(product.price) }} each</p>
        </div>
        <QuantityStepper
            ref="stepper"
            class="cm-cart-qty"
            hide-label
            :name="name"
            :model-value="item.quantity"
            :disabled="busy"
            @update:model-value="change"
        />
        <p class="cm-cart-subtotal">{{ formatPrice(item.subtotal) }}</p>
        <button
            type="button"
            class="label cm-cart-remove"
            :aria-label="`Remove ${name}`"
            :disabled="busy"
            @click="emit('remove', item.productId)"
        >
            Remove
        </button>
        <p v-if="error" class="cm-error cm-cart-row-error" role="alert">{{ error }}</p>
    </li>
</template>
