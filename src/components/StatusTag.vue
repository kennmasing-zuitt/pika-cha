<script setup>
    // A small pill that says why a product cannot be bought. Text comes from lib/supply.js.
    defineProps({
        text: { type: String, required: true },
    });
</script>

<template>
    <span class="cm-chip cm-tag">{{ text }}</span>
</template>
