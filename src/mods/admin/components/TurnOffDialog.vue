<script setup>
    import { ref, useId, watch } from "vue";
    import ConfirmDialog from "./ConfirmDialog.vue";

    // Turning a product off asks why: Out of stock (the default) or Discontinued. Confirm emits the
    // reason the server's archive route takes (`out_of_stock` | `discontinued`); cancel changes nothing.
    const props = defineProps({
        open: { type: Boolean, default: false },
        name: { type: String, default: "" },
        busy: { type: Boolean, default: false },
    });
    const emit = defineEmits(["confirm", "close"]);

    const REASONS = [
        { value: "out_of_stock", label: "Out of stock" },
        { value: "discontinued", label: "Discontinued" },
    ];
    const group = useId();
    const reason = ref("out_of_stock");

    // Every opening starts on the default.
    watch(
        () => props.open,
        (isOpen) => {
            if (isOpen) reason.value = "out_of_stock";
        },
    );
</script>

<template>
    <ConfirmDialog
        :open="open"
        :title="`Turn off ${name}?`"
        confirm-label="Turn off"
        :busy="busy"
        @confirm="emit('confirm', reason)"
        @close="emit('close')"
    >
        <fieldset class="cm-reasons" :disabled="busy">
            <legend class="visually-hidden">Reason</legend>
            <label v-for="item in REASONS" :key="item.value" class="cm-reason">
                <input v-model="reason" type="radio" :name="group" :value="item.value" />
                <span>{{ item.label }}</span>
            </label>
        </fieldset>
    </ConfirmDialog>
</template>
