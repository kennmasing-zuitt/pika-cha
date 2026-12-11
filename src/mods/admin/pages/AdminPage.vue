<script setup>
    import { onMounted, ref } from "vue";
    import { useRouter } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import { listAll } from "../admin.api.js";
    import ProductForm from "../components/ProductForm.vue";
    import ProductTable from "../components/ProductTable.vue";
    import SavedBanner from "../components/SavedBanner.vue";

    const router = useRouter();
    const products = ref([]);
    const loading = ref(true);
    const error = ref("");
    // The first load failed: there is no list to show, only the error.
    const loadFailed = ref(false);
    const formOpen = ref(false);
    const savedName = ref("");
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
        editing.value = null;
        formOpen.value = true;
    }

    function openEdit(product) {
        savedName.value = "";
        editing.value = product;
        formOpen.value = true;
    }

    function closeForm() {
        formOpen.value = false;
        editing.value = null;
    }

    async function onSaved(product) {
        closeForm();
        savedName.value = product.name;
        await load(false);
    }
</script>

<template>
    <section class="cm-admin" :aria-busy="loading">
        <!-- Everything behind the pop-up is inert while it is open. -->
        <div :inert="formOpen || undefined">
            <div class="cm-admin-head">
                <h1 class="h-anton cm-admin-title">Products</h1>
                <button class="btn btn-primary cm-admin-add" type="button" @click="openForm">
                    Add product
                </button>
            </div>
            <SavedBanner v-if="savedName" :name="savedName" />
            <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
            <ProductTable v-if="!loading && !loadFailed" :products="products" @edit="openEdit" />
        </div>
        <ProductForm
            :open="formOpen"
            :product="editing"
            @close="closeForm"
            @saved="onSaved"
            @forbidden="toShop"
        />
    </section>
</template>
