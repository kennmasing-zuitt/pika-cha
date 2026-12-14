<script setup>
    import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
    import { RouterLink, useRoute } from "vue-router";

    // The admin's "Dashboard ▾" nav item. From 768px up it is a button that opens a small menu (Products,
    // Orders, Users); below 768px it is a plain label with the same three links always shown inside the drawer.
    // CSS decides which of the two shows. The views are chosen by `?view=`; no query means Products.
    const route = useRoute();
    const open = ref(false);
    const root = useTemplateRef("root");
    const button = useTemplateRef("button");

    const items = [
        { text: "Products", view: "products", to: { name: "Dashboard" } },
        { text: "Orders", view: "orders", to: { name: "Dashboard", query: { view: "orders" } } },
        { text: "Users", view: "users", to: { name: "Dashboard", query: { view: "users" } } },
    ];

    const onDashboard = computed(() => route.name === "Dashboard");
    const current = computed(() => {
        const view = [route.query.view].flat()[0];
        return view === "orders" || view === "users" ? view : "products";
    });

    function close({ refocus = false } = {}) {
        if (!open.value) return;
        open.value = false;
        if (refocus) button.value?.focus();
    }

    function onKeydown(event) {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close({ refocus: true });
    }

    function onPointerDown(event) {
        if (root.value && !root.value.contains(event.target)) close();
    }

    watch(open, (isOpen) => {
        const method = isOpen ? "addEventListener" : "removeEventListener";
        document[method]("keydown", onKeydown);
        document[method]("pointerdown", onPointerDown);
    });
    onBeforeUnmount(() => {
        document.removeEventListener("keydown", onKeydown);
        document.removeEventListener("pointerdown", onPointerDown);
    });

    // Picking a view (or any route change) closes the menu.
    watch(
        () => route.fullPath,
        () => close(),
    );
</script>

<template>
    <div ref="root" class="cm-dash">
        <button
            ref="button"
            class="nav-link cm-dash-button"
            :class="{ 'cm-dash-current': onDashboard }"
            type="button"
            aria-controls="dashboard-menu"
            :aria-expanded="open ? 'true' : 'false'"
            @click="open = !open"
        >
            Dashboard<span class="cm-dash-caret" aria-hidden="true">▾</span>
        </button>
        <span class="nav-link cm-dash-label">Dashboard</span>
        <div id="dashboard-menu" class="cm-dash-pop" :class="{ 'is-open': open }">
            <RouterLink
                v-for="item in items"
                :key="item.view"
                class="nav-link cm-dash-link"
                :class="{ 'cm-dash-current': onDashboard && current === item.view }"
                :to="item.to"
                active-class=""
                exact-active-class=""
                :aria-current="onDashboard && current === item.view ? 'page' : undefined"
                >{{ item.text }}</RouterLink
            >
        </div>
    </div>
</template>
