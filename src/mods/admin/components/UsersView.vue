<script setup>
    import { computed, onMounted, ref } from "vue";
    import { useRouter } from "vue-router";
    import { messageOf } from "../../../lib/apiError.js";
    import { listUsers, setAsAdmin } from "../admin.api.js";
    import MakeAdminDialog from "./MakeAdminDialog.vue";

    // Everyone from GET /users/all: an ADMIN chip, or SHOPPER and MAKE ADMIN (confirm first).
    const router = useRouter();
    const users = ref([]);
    const loading = ref(true);
    const error = ref("");
    // The user the open dialog is about; busy = its PATCH is in flight.
    const pending = ref(null);
    const busy = ref(false);

    const nameOf = (user) => `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim();

    // A 403 means this account is not an admin (the server decides): go to the shop.
    async function toShop() {
        await router.replace({ name: "Home" });
    }

    onMounted(async () => {
        try {
            users.value = (await listUsers()).users;
        } catch (err) {
            if (err?.response?.status === 403) {
                await toShop();
                return;
            }
            error.value = messageOf(err);
        } finally {
            loading.value = false;
        }
    });

    function ask(user) {
        error.value = "";
        pending.value = user;
    }

    function cancel() {
        if (busy.value) return;
        pending.value = null;
    }

    // One PATCH per confirm; both 200 bodies mean "now an admin".
    async function confirm() {
        if (busy.value || !pending.value) return;
        const user = pending.value;
        busy.value = true;
        try {
            await setAsAdmin(user._id);
            users.value = users.value.map((u) =>
                u._id === user._id ? { ...u, isAdmin: true } : u,
            );
            pending.value = null;
        } catch (err) {
            pending.value = null;
            if (err?.response?.status === 403) {
                await toShop();
                return;
            }
            error.value = messageOf(err);
        } finally {
            busy.value = false;
        }
    }

    const empty = computed(() => !loading.value && !error.value && users.value.length === 0);
</script>

<template>
    <div class="cm-users" :aria-busy="loading">
        <!-- Everything behind the pop-up is inert while it is open. -->
        <div :inert="pending ? true : undefined">
            <p v-if="error" class="cm-error" role="alert">{{ error }}</p>
            <!-- TODO(ECA-34): Kenneth confirms the empty line. -->
            <p v-if="empty" class="cm-empty">No users yet.</p>
            <ul v-if="users.length" class="cm-card cm-user-list">
                <li v-for="user in users" :key="user._id" class="cm-user">
                    <div class="cm-user-who">
                        <h2 class="h-anton cm-user-name">{{ nameOf(user) }}</h2>
                        <p class="cm-user-email">{{ user.email }}</p>
                    </div>
                    <div class="cm-user-role">
                        <span v-if="user.isAdmin" class="cm-chip cm-chip-admin">Admin</span>
                        <template v-else>
                            <span class="label cm-user-shopper">Shopper</span>
                            <button
                                class="btn btn-secondary cm-user-make"
                                type="button"
                                :aria-label="`Make admin ${nameOf(user)}`"
                                @click="ask(user)"
                            >
                                Make admin
                            </button>
                        </template>
                    </div>
                </li>
            </ul>
        </div>
        <MakeAdminDialog
            :open="pending !== null"
            :user="pending"
            :busy="busy"
            @confirm="confirm"
            @close="cancel"
        />
    </div>
</template>
