<script setup>
    import { useTheme } from "../lib/theme.js";

    const { isDark, toggle } = useTheme();
</script>

<template>
    <button
        type="button"
        class="cm-theme-toggle"
        :aria-label="isDark ? 'Switch to light theme' : 'Switch to dark theme'"
        @click="toggle"
    >
        <i class="bi" :class="isDark ? 'bi-sun' : 'bi-moon'" aria-hidden="true"></i>
    </button>
</template>
