<script setup>
    defineProps({ active: { type: Boolean, required: true } });
</script>

<template>
    <span class="cm-chip" :class="active ? 'cm-chip-active' : 'cm-chip-inactive'">{{
        active ? "Active" : "Inactive"
    }}</span>
</template>
