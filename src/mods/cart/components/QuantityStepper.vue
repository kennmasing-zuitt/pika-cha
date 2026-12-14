<script setup>
    import { computed, useId, useTemplateRef } from "vue";
    import { LIMIT_COPY } from "../../../lib/supply.js";

    // hideLabel: cart rows show no QUANTITY text; the group keeps it as its accessible name.
    // name: product name, so the buttons read "Decrease quantity of <name>".
    // max: the highest quantity the stepper allows (no limit by default). At the cap + is disabled and
    // the line "Limited supply: max 5" shows; a max below 1 disables both buttons.
    const props = defineProps({
        modelValue: { type: Number, default: 1 },
        disabled: { type: Boolean, default: false },
        hideLabel: { type: Boolean, default: false },
        name: { type: String, default: "" },
        max: { type: Number, default: Infinity },
    });
    const emit = defineEmits(["update:modelValue"]);
    const labelId = useId();
    const minus = useTemplateRef("minus");
    const plus = useTemplateRef("plus");

    const atCap = computed(() => Number.isFinite(props.max) && props.modelValue >= props.max);

    function step(by) {
        const next = props.modelValue + by;
        if (next >= 1 && next <= Math.max(props.max, props.modelValue)) {
            emit("update:modelValue", next);
        }
    }

    const suffix = () => (props.name ? ` of ${props.name}` : "");

    // Puts focus back on the button that was used; if it is disabled now (− at 1), on the other one.
    function focus(which) {
        const first = which === "minus" ? minus.value : plus.value;
        const other = which === "minus" ? plus.value : minus.value;
        (first && !first.disabled ? first : other)?.focus();
    }

    defineExpose({ focus });
</script>

<template>
    <div class="cm-qty-field">
        <span :id="labelId" :class="['label', { 'visually-hidden': hideLabel }]">Quantity</span>
        <div class="cm-qty" role="group" :aria-labelledby="labelId">
            <button
                ref="minus"
                type="button"
                class="cm-qty-btn"
                :aria-label="`Decrease quantity${suffix()}`"
                :disabled="disabled || max < 1 || modelValue <= 1"
                @click="step(-1)"
            >
                <i class="bi bi-dash" aria-hidden="true"></i>
            </button>
            <span class="cm-qty-value" aria-live="polite">{{ modelValue }}</span>
            <button
                ref="plus"
                type="button"
                class="cm-qty-btn"
                :aria-label="`Increase quantity${suffix()}`"
                :disabled="disabled || atCap"
                @click="step(1)"
            >
                <i class="bi bi-plus" aria-hidden="true"></i>
            </button>
        </div>
        <p v-if="atCap" class="cm-limit">{{ LIMIT_COPY }}</p>
    </div>
</template>
