<script setup>
    import { computed, nextTick, useTemplateRef, watch } from "vue";
    import StatusTag from "../../../components/StatusTag.vue";
    import { formatPrice } from "../../../lib/money.js";
    import { LOAD_FAILED_COPY, MAX_PER_PRODUCT, unavailableTag } from "../../../lib/supply.js";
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

    const name = computed(() =>
        props.product === null ? LOAD_FAILED_COPY : (props.product?.name ?? ""),
    );
    // "Out of stock" / "Discontinued" / "Not for sale right now" for an inactive product, else "".
    const tag = computed(() => unavailableTag(props.product));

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
        <span class="cm-product-well cm-cart-well"
            ><TinImage v-if="product !== null" :name="name"
        /></span>
        <div class="cm-cart-info">
            <h2 class="h-anton cm-cart-name">{{ name }}</h2>
            <StatusTag v-if="tag" :text="tag" />
            <p v-if="product" class="cm-cart-each">{{ formatPrice(product.price) }} each</p>
        </div>
        <template v-if="product !== null">
            <QuantityStepper
                ref="stepper"
                class="cm-cart-qty"
                hide-label
                :name="name"
                :model-value="item.quantity"
                :max="MAX_PER_PRODUCT"
                :disabled="busy || Boolean(tag)"
                @update:model-value="change"
            />
            <p class="cm-cart-subtotal">{{ formatPrice(item.subtotal) }}</p>
        </template>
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
