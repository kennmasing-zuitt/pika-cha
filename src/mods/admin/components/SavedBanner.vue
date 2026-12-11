<script setup>
    defineProps({ name: { type: String, required: true } });
</script>

<template>
    <p class="cm-alert cm-alert-success cm-saved" role="status">
        <i class="bi bi-check-circle" aria-hidden="true"></i>
        {{ name }} saved.
    </p>
</template>
