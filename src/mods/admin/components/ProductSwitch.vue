<script setup>
    import { computed } from "vue";

    const props = defineProps({
        product: { type: Object, required: true },
        busy: { type: Boolean, default: false },
    });
    const emit = defineEmits(["toggle"]);

    const active = computed(() => props.product.isActive === true);

    // aria-disabled (not disabled) keeps the focus on the switch while the request runs.
    function onClick() {
        if (props.busy) return;
        emit("toggle", props.product);
    }
</script>

<template>
    <button
        class="cm-switch"
        :class="{ 'cm-switch-on': active }"
        type="button"
        role="switch"
        :aria-checked="active ? 'true' : 'false'"
        :aria-label="`${active ? 'Deactivate' : 'Activate'} ${product.name}`"
        :aria-disabled="busy ? 'true' : undefined"
        @click="onClick"
    >
        <span class="cm-switch-track" aria-hidden="true"><span class="cm-switch-knob"></span></span>
    </button>
</template>
