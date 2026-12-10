<script setup>
    import { storeToRefs } from "pinia";
    import { useCounterStore } from "../stores/counter.js";

    const { count } = storeToRefs(useCounterStore());
</script>

<template>
    <section class="cm-section">
        <div class="label origin-highlight">Shared store</div>
        <h1 class="h-anton">About</h1>
        <p>The store still remembers: <span class="price">{{ count }}</span></p>
    </section>
</template>
