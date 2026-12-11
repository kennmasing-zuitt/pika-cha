<script setup>
    import { useId, useTemplateRef } from "vue";

    // hideLabel: cart rows show no QUANTITY text; the group keeps it as its accessible name.
    // name: product name, so the buttons read "Decrease quantity of <name>".
    const props = defineProps({
        modelValue: { type: Number, default: 1 },
        disabled: { type: Boolean, default: false },
        hideLabel: { type: Boolean, default: false },
        name: { type: String, default: "" },
    });
    const emit = defineEmits(["update:modelValue"]);
    const labelId = useId();
    const minus = useTemplateRef("minus");
    const plus = useTemplateRef("plus");

    function step(by) {
        const next = props.modelValue + by;
        if (next >= 1) emit("update:modelValue", next);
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
                :disabled="disabled || modelValue <= 1"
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
                :disabled="disabled"
                @click="step(1)"
            >
                <i class="bi bi-plus" aria-hidden="true"></i>
            </button>
        </div>
    </div>
</template>
