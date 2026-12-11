<script setup>
    defineProps({
        name: { type: String, required: true },
        // After Deactivate the same green banner says the product is hidden from the shop.
        hidden: { type: Boolean, default: false },
    });
</script>

<template>
    <p class="cm-alert cm-alert-success cm-saved" role="status">
        <i class="bi bi-check-circle" aria-hidden="true"></i>
        <!-- TODO(ECA-17): Kenneth confirms the "hidden from the shop" line (Figma text, not in approved copy). -->
        <template v-if="hidden"
            >{{ name }} is hidden from the shop. Turn it back on any time.</template
        >
        <template v-else>{{ name }} saved.</template>
    </p>
</template>
