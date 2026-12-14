<script setup>
    import { onMounted, ref } from "vue";
    import { useRouter } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import { activateProduct, archiveProduct, listAll } from "../admin.api.js";
    import ProductForm from "../components/ProductForm.vue";
    import ProductTable from "../components/ProductTable.vue";
    import SavedBanner from "../components/SavedBanner.vue";
    import TurnOffDialog from "../components/TurnOffDialog.vue";

    const router = useRouter();
    const products = ref([]);
    const loading = ref(true);
    const error = ref("");
    // The first load failed: there is no list to show, only the error.
    const loadFailed = ref(false);
    const formOpen = ref(false);
    const savedName = ref("");
    // Name of the product just deactivated (green banner, Figma "deactivated" frame).
    const hiddenName = ref("");
    // _id of the row with an archive/activate request in flight (one request per row).
    const busyId = ref("");
    // The product being edited; null means the form is in create mode.
    const editing = ref(null);

    // A 403 means this account is not an admin (the server decides): go to the shop.
    async function toShop() {
        await router.replace({ name: "Home" });
    }

    async function load(first) {
        try {
            products.value = await listAll();
            error.value = "";
            loadFailed.value = false;
        } catch (err) {
            if (err?.response?.status === 403) {
                await toShop();
                return;
            }
            error.value = messageOf(err);
            // A failed refresh keeps the list and the banner on screen.
            if (first) loadFailed.value = true;
        } finally {
            loading.value = false;
        }
    }

    onMounted(() => load(true));

    function openForm() {
        savedName.value = "";
        hiddenName.value = "";
        editing.value = null;
        formOpen.value = true;
    }

    function openEdit(product) {
        savedName.value = "";
        hiddenName.value = "";
        editing.value = product;
        formOpen.value = true;
    }

    function closeForm() {
        formOpen.value = false;
        editing.value = null;
    }

    async function onSaved(product) {
        closeForm();
        hiddenName.value = "";
        savedName.value = product.name;
        await load(false);
    }

    // The product whose turn-off dialog is open (it asks for the reason first).
    const turningOff = ref(null);

    // Turning on is the switch alone. Turning off opens the reason dialog; its TURN OFF sends the request.
    function onToggle(product) {
        if (busyId.value === product._id) return;
        if (product.isActive === true) {
            turningOff.value = product;
            return;
        }
        change(product, true);
    }

    function cancelTurnOff() {
        if (busyId.value) return;
        turningOff.value = null;
    }

    function confirmTurnOff(reason) {
        if (busyId.value || !turningOff.value) return;
        return change(turningOff.value, false, reason);
    }

    // Archive (with the reason) or activate. The 200 body has no product, so the row follows the
    // request that succeeded; no reload, no second list call.
    async function change(product, activate, reason) {
        busyId.value = product._id;
        savedName.value = "";
        hiddenName.value = "";
        error.value = "";
        try {
            await (activate ? activateProduct(product._id) : archiveProduct(product._id, reason));
            products.value = products.value.map((p) =>
                p._id === product._id
                    ? { ...p, isActive: activate, unavailableReason: activate ? null : reason }
                    : p,
            );
            turningOff.value = null;
            if (!activate) hiddenName.value = product.name;
        } catch (err) {
            turningOff.value = null;
            if (err?.response?.status === 403) {
                await toShop();
                return;
            }
            error.value = messageOf(err);
        } finally {
            busyId.value = "";
        }
    }
</script>

<template>
    <section class="cm-admin" :aria-busy="loading">
        <!-- Everything behind the pop-up is inert while it is open. -->
        <div :inert="formOpen || turningOff ? true : undefined">
            <div class="cm-admin-head">
                <h1 class="h-anton cm-admin-title">Products</h1>
                <button class="btn btn-primary cm-admin-add" type="button" @click="openForm">
                    Add product
                </button>
            </div>
            <SavedBanner v-if="savedName" :name="savedName" />
            <SavedBanner v-else-if="hiddenName" :name="hiddenName" hidden />
            <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
            <ProductTable
                v-if="!loading && !loadFailed"
                :products="products"
                :busy-id="busyId"
                @edit="openEdit"
                @toggle="onToggle"
            />
        </div>
        <ProductForm
            :open="formOpen"
            :product="editing"
            @close="closeForm"
            @saved="onSaved"
            @forbidden="toShop"
        />
        <TurnOffDialog
            :open="turningOff !== null"
            :name="turningOff?.name ?? ''"
            :busy="turningOff !== null && busyId === turningOff._id"
            @confirm="confirmTurnOff"
            @close="cancelTurnOff"
        />
    </section>
</template>
