<script setup>
    import tinDark from "../../../assets/tin-dark-leaf.jpg";
    import tinLight from "../../../assets/tin-light.jpg";
</script>

<template>
    <!-- The server has no product image: one tin for every product. CSS shows the one for the theme. -->
    <span class="cm-tin" aria-hidden="true">
        <img class="cm-tin-light" :src="tinLight" alt="" />
        <img class="cm-tin-dark" :src="tinDark" alt="" />
    </span>
</template>
