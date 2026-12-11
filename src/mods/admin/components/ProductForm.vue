<script setup>
    import { nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
    import { messageOf } from "../../../lib/apiError.js";
    import { createProduct, updateProduct } from "../admin.api.js";
    import { toPayload, validateProduct } from "../validation.js";

    // The shared pop-up form. Create mode without `product`; edit mode when a product is passed.
    const props = defineProps({
        open: { type: Boolean, default: false },
        product: { type: Object, default: null },
    });
    const emit = defineEmits(["saved", "close", "forbidden"]);

    const FIELDS = ["name", "description", "price"];
    const dialog = ref(null);
    const nameInput = ref(null);
    const values = reactive({ name: "", description: "", price: "" });
    const errors = ref({});
    const banner = ref("");
    const sending = ref(false);
    let opener = null;

    function reset() {
        const current = props.product;
        values.name = current ? current.name : "";
        values.description = current ? current.description : "";
        values.price = current ? Number(current.price).toFixed(2) : "";
        errors.value = {};
        banner.value = "";
        sending.value = false;
    }

    watch(
        () => props.open,
        async (isOpen) => {
            if (isOpen) {
                opener = document.activeElement;
                reset();
                document.body.style.overflow = "hidden";
                await nextTick();
                nameInput.value?.focus();
            } else {
                document.body.style.overflow = "";
                // Back to the button that opened the form.
                await nextTick();
                opener?.focus?.();
                opener = null;
            }
        },
        { immediate: true },
    );

    onBeforeUnmount(() => {
        document.body.style.overflow = "";
    });

    function close() {
        if (sending.value) return;
        emit("close");
    }

    async function submit() {
        if (sending.value) return;
        banner.value = "";
        errors.value = validateProduct(values);
        if (Object.keys(errors.value).length) {
            // Put the cursor on the first field that needs fixing.
            const first = FIELDS.find((field) => errors.value[field]);
            dialog.value?.querySelector(`#product-${first}`)?.focus();
            return;
        }
        sending.value = true;
        try {
            const payload = toPayload(values);
            if (props.product) {
                // The update answer has no product in it: hand back the edited one.
                await updateProduct(props.product._id, payload);
                sending.value = false;
                emit("saved", { ...props.product, ...payload });
            } else {
                const created = await createProduct(payload);
                sending.value = false;
                emit("saved", created);
            }
        } catch (err) {
            sending.value = false;
            // A 403 means this account is not an admin: the page sends the user to the shop.
            if (err?.response?.status === 403) {
                emit("forbidden");
                return;
            }
            banner.value = messageOf(err);
        }
    }

    const FOCUSABLE =
        'button:not([disabled]), input, textarea, [href], [tabindex]:not([tabindex="-1"])';

    function onKeydown(event) {
        if (event.key === "Escape") {
            event.stopPropagation();
            close();
            return;
        }
        if (event.key !== "Tab") return;
        // Keep Tab inside the dialog.
        const items = [...dialog.value.querySelectorAll(FOCUSABLE)];
        if (!items.length) return;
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
            class="cm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-form-title"
            @keydown="onKeydown"
        >
            <div class="cm-modal-head">
                <h2 id="product-form-title" class="h-anton cm-modal-title">
                    {{ product ? "Edit product" : "Add product" }}
                </h2>
                <button
                    class="cm-modal-close"
                    type="button"
                    aria-label="Close"
                    :disabled="sending"
                    @click="close"
                >
                    <i class="bi bi-x-lg" aria-hidden="true"></i>
                </button>
            </div>
            <form novalidate :aria-busy="sending" @submit.prevent="submit">
                <div class="cm-field">
                    <label class="label" for="product-name">Name</label>
                    <input
                        id="product-name"
                        ref="nameInput"
                        v-model="values.name"
                        type="text"
                        autocomplete="off"
                        placeholder="Product name"
                        :aria-invalid="errors.name ? 'true' : undefined"
                        :aria-describedby="errors.name ? 'product-name-error' : undefined"
                    />
                    <p v-if="errors.name" id="product-name-error" class="cm-field-error">
                        <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                        {{ errors.name }}
                    </p>
                </div>
                <div class="cm-field">
                    <label class="label" for="product-description">Description</label>
                    <textarea
                        id="product-description"
                        v-model="values.description"
                        rows="4"
                        placeholder="What it tastes like and where it comes from"
                        :aria-invalid="errors.description ? 'true' : undefined"
                        :aria-describedby="
                            errors.description ? 'product-description-error' : undefined
                        "
                    ></textarea>
                    <p
                        v-if="errors.description"
                        id="product-description-error"
                        class="cm-field-error"
                    >
                        <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                        {{ errors.description }}
                    </p>
                </div>
                <div class="cm-field">
                    <label class="label" for="product-price">Price (USD)</label>
                    <input
                        id="product-price"
                        v-model="values.price"
                        type="text"
                        inputmode="decimal"
                        autocomplete="off"
                        placeholder="0.00"
                        :aria-invalid="errors.price ? 'true' : undefined"
                        :aria-describedby="errors.price ? 'product-price-error' : undefined"
                    />
                    <p v-if="errors.price" id="product-price-error" class="cm-field-error">
                        <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                        {{ errors.price }}
                    </p>
                </div>
                <p v-if="banner" class="cm-banner-error" role="alert">
                    <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                    {{ banner }}
                </p>
                <div class="cm-modal-actions">
                    <button
                        class="btn btn-secondary"
                        type="button"
                        :disabled="sending"
                        @click="close"
                    >
                        Cancel
                    </button>
                    <button
                        class="btn btn-primary"
                        type="submit"
                        :disabled="sending"
                        :aria-busy="sending"
                    >
                        {{ product ? "Save changes" : "Add product" }}
                    </button>
                </div>
            </form>
        </div>
    </div>
</template>
