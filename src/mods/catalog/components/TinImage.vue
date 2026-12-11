<script setup>
    import { computed } from "vue";
    import tinDark from "../../../assets/tin-dark-leaf.jpg";
    import tinLight from "../../../assets/tin-light.jpg";

    // The server has no product image field (frozen until after Capstone 3).
    // Each tin is matched by product name: "Kyoto Shade" -> tins/kyoto-shade.webp.
    // Unknown names fall back to the shared tin, which CSS picks per theme.
    const tins = import.meta.glob("../../../assets/tins/*.webp", {
        eager: true,
        import: "default",
    });

    const props = defineProps({
        name: { type: String, default: "" },
    });

    const slug = computed(() =>
        props.name
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, ""),
    );
    const own = computed(() => tins[`../../../assets/tins/${slug.value}.webp`] || null);
</script>

<template>
    <span class="cm-tin" aria-hidden="true">
        <img v-if="own" class="cm-tin-own" :src="own" alt="" />
        <template v-else>
            <img class="cm-tin-light" :src="tinLight" alt="" />
            <img class="cm-tin-dark" :src="tinDark" alt="" />
        </template>
    </span>
</template>
