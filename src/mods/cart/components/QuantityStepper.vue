<script setup>
    import { useId } from "vue";

    const props = defineProps({
        modelValue: { type: Number, default: 1 },
        disabled: { type: Boolean, default: false },
    });
    const emit = defineEmits(["update:modelValue"]);
    const labelId = useId();

    function step(by) {
        const next = props.modelValue + by;
        if (next >= 1) emit("update:modelValue", next);
    }
</script>

<template>
    <div class="cm-qty-field">
        <span :id="labelId" class="label">Quantity</span>
        <div class="cm-qty" role="group" :aria-labelledby="labelId">
            <button
                type="button"
                class="cm-qty-btn"
                aria-label="Decrease quantity"
                :disabled="disabled || modelValue <= 1"
                @click="step(-1)"
            >
                <i class="bi bi-dash" aria-hidden="true"></i>
            </button>
            <span class="cm-qty-value" aria-live="polite">{{ modelValue }}</span>
            <button
                type="button"
                class="cm-qty-btn"
                aria-label="Increase quantity"
                :disabled="disabled"
                @click="step(1)"
            >
                <i class="bi bi-plus" aria-hidden="true"></i>
            </button>
        </div>
    </div>
</template>
