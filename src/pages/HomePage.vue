<script setup>
    import { Notyf } from "notyf";
    import { storeToRefs } from "pinia";
    import { useCounterStore } from "../stores/counter.js";

    const notyf = new Notyf();
    const counter = useCounterStore();
    const { count, double } = storeToRefs(counter);

    function handleClick() {
        counter.increment();
        notyf.success(`Count is now ${count.value}`);
    }
</script>

<template>
    <section class="hero-band">
        <div class="label">Pinia counter</div>
        <h1 class="display">Home</h1>
        <p>Count: <span class="price">{{ count }}</span> (double: {{ double }})</p>
        <button type="button" class="btn btn-primary" @click="handleClick">Add one</button>
    </section>
</template>
