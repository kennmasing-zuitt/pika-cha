<script setup>
    import { nextTick, onBeforeUnmount, ref, watch } from "vue";

    // Confirm dialog for CLEAR CART. count = total quantity. busy = the clear request is running.
    const props = defineProps({
        open: { type: Boolean, default: false },
        count: { type: Number, required: true },
        busy: { type: Boolean, default: false },
    });
    const emit = defineEmits(["confirm", "close"]);

    const dialog = ref(null);
    const keepButton = ref(null);
    let opener = null;

    watch(
        () => props.open,
        async (isOpen) => {
            if (isOpen) {
                opener = document.activeElement;
                document.body.style.overflow = "hidden";
                await nextTick();
                // The safe choice gets the focus.
                keepButton.value?.focus();
            } else {
                document.body.style.overflow = "";
                await nextTick();
                // Back to the button that opened it, unless that button is gone (empty cart).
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

    const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

    function onKeydown(event) {
        if (event.key === "Escape") {
            event.stopPropagation();
            close();
            return;
        }
        if (event.key !== "Tab") return;
        // Keep Tab inside the dialog.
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
            aria-labelledby="clear-cart-title"
            :aria-busy="busy"
            @keydown="onKeydown"
        >
            <h2 id="clear-cart-title" class="h-anton cm-modal-title">Clear your cart?</h2>
            <p class="cm-confirm-text">This removes all {{ count }} items.</p>
            <div class="cm-modal-actions">
                <button
                    ref="keepButton"
                    class="btn btn-secondary"
                    type="button"
                    :disabled="busy"
                    @click="close"
                >
                    Keep items
                </button>
                <button
                    class="btn btn-primary"
                    type="button"
                    :disabled="busy"
                    :aria-busy="busy"
                    @click="confirm"
                >
                    Clear cart
                </button>
            </div>
        </div>
    </div>
</template>
