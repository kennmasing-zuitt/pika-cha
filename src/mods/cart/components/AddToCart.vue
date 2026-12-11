<script setup>
    import { ref } from "vue";
    import { RouterLink } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import { useCartStore } from "../cart.store.js";
    import QuantityStepper from "./QuantityStepper.vue";

    const props = defineProps({
        product: { type: Object, required: true },
    });

    const cart = useCartStore();
    const quantity = ref(1);
    const busy = ref(false);
    const error = ref("");
    // Set after a 201: the quantity that click added.
    const added = ref(0);

    async function addToCart() {
        if (busy.value) return;
        busy.value = true;
        error.value = "";
        const sent = quantity.value;
        try {
            await cart.add(props.product, sent);
            added.value = sent;
        } catch (err) {
            error.value = messageOf(err);
        } finally {
            busy.value = false;
        }
    }
</script>

<template>
    <div class="cm-add">
        <p v-if="added" class="cm-alert cm-alert-success cm-added" role="status">
            <i class="bi bi-check-circle" aria-hidden="true"></i>
            Added {{ added }} × {{ product.name }} to your cart.
        </p>
        <QuantityStepper v-model="quantity" :disabled="busy" />
        <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
        <div class="cm-add-row">
            <button type="button" class="btn btn-primary" :disabled="busy" @click="addToCart">
                Add to cart
            </button>
            <RouterLink v-if="added" class="btn btn-secondary" to="/cart">View cart</RouterLink>
        </div>
    </div>
</template>
