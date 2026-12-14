<script setup>
    import ConfirmDialog from "./ConfirmDialog.vue";

    // Confirms promoting one user: the title names them, the line says what it means.
    defineProps({
        open: { type: Boolean, default: false },
        // A user from GET /users/all: { firstName, lastName, email }.
        user: { type: Object, default: null },
        busy: { type: Boolean, default: false },
    });
    defineEmits(["confirm", "close"]);

    const nameOf = (user) => `${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim();
</script>

<template>
    <ConfirmDialog
        :open="open"
        :title="`Make ${nameOf(user)} an admin?`"
        :text="`${user?.email ?? ''} gets full access to the dashboard. This can't be undone here.`"
        confirm-label="Make admin"
        :busy="busy"
        @confirm="$emit('confirm')"
        @close="$emit('close')"
    />
</template>
