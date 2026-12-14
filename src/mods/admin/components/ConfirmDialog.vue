<script setup>
    import { nextTick, onBeforeUnmount, ref, useId, watch } from "vue";

    // A confirm pop-up in the same pattern as the clear-cart dialog: scrim, focus moves in, Tab stays inside,
    // Esc and the cancel button close it, focus returns to the control that opened it, the page cannot scroll.
    // The default slot holds extra content (the turn-off reasons). busy = the request behind confirm is running.
    const props = defineProps({
        open: { type: Boolean, default: false },
        title: { type: String, required: true },
        text: { type: String, default: "" },
        confirmLabel: { type: String, required: true },
        cancelLabel: { type: String, default: "Cancel" },
        busy: { type: Boolean, default: false },
    });
    const emit = defineEmits(["confirm", "close"]);

    const titleId = useId();
    const dialog = ref(null);
    let opener = null;

    // A radio group is one Tab stop: the checked radio.
    const FOCUSABLE =
        'button:not([disabled]), input:not([disabled]):not([type="radio"]), input[type="radio"]:checked:not([disabled]), [href]';

    watch(
        () => props.open,
        async (isOpen) => {
            if (isOpen) {
                opener = document.activeElement;
                document.body.style.overflow = "hidden";
                await nextTick();
                // First control in the dialog: the checked reason, else the safe CANCEL button.
                dialog.value?.querySelector(FOCUSABLE)?.focus();
            } else {
                document.body.style.overflow = "";
                await nextTick();
                if (opener?.isConnected) opener.focus?.();
                opener = null;
            }
        },
        { immediate: true },
    );

    onBeforeUnmount(() => {
        document.body.style.overflow = "";
    });

    function close() {
        if (props.busy) return;
        emit("close");
    }

    function confirm() {
        if (props.busy) return;
        emit("confirm");
    }

    function onKeydown(event) {
        if (event.key === "Escape") {
            event.stopPropagation();
            close();
            return;
        }
        if (event.key !== "Tab") return;
        const items = [...dialog.value.querySelectorAll(FOCUSABLE)];
        if (!items.length) {
            event.preventDefault();
            return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }
</script>

<template>
    <div v-if="open" class="cm-modal-scrim">
        <div
            ref="dialog"
            class="cm-modal cm-confirm"
            role="dialog"
            aria-modal="true"
            :aria-labelledby="titleId"
            :aria-busy="busy"
            @keydown="onKeydown"
        >
            <h2 :id="titleId" class="h-anton cm-modal-title">{{ title }}</h2>
            <p v-if="text" class="cm-confirm-text">{{ text }}</p>
            <slot></slot>
            <div class="cm-modal-actions">
                <button class="btn btn-secondary" type="button" :disabled="busy" @click="close">
                    {{ cancelLabel }}
                </button>
                <button
                    class="btn btn-primary"
                    type="button"
                    :disabled="busy"
                    :aria-busy="busy"
                    @click="confirm"
                >
                    {{ confirmLabel }}
                </button>
            </div>
        </div>
    </div>
</template>
