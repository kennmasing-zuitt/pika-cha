<script setup>
    import { useRoute } from "vue-router";

    const route = useRoute();
</script>

<template>
    <!-- TODO(ECA-11): real Log in form. Kenneth confirms any after-register notice copy. -->
    <section class="cm-auth-single" :data-state="route.query.registered ? 'registered' : undefined">
        <h1 class="h-anton">Log in</h1>
    </section>
</template>
