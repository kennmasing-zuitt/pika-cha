<script setup>
    import { computed, reactive, ref } from "vue";
    import { messageOf } from "../../../lib/apiError.js";
    import { changePassword } from "../auth.api.js";
    import { useAuthStore } from "../auth.store.js";
    import { validatePasswordChange } from "../validation.js";

    const auth = useAuthStore();

    // Read-only details come from the user the auth store already loaded (GET /users/details). The password
    // field of that document is blank and is never shown.
    const details = computed(() => [
        {
            key: "name",
            label: "Name",
            value: `${auth.user?.firstName ?? ""} ${auth.user?.lastName ?? ""}`.trim(),
        },
        { key: "email", label: "Email", value: auth.user?.email ?? "" },
        { key: "mobile", label: "Mobile number", value: auth.user?.mobileNo ?? "" },
    ]);

    const fields = [
        { name: "currentPassword", label: "Current password", autocomplete: "current-password" },
        { name: "newPassword", label: "New password", autocomplete: "new-password" },
        { name: "confirm", label: "Confirm new password", autocomplete: "new-password" },
    ];
    const values = reactive({ currentPassword: "", newPassword: "", confirm: "" });
    const errors = ref({});
    const formError = ref("");
    const saved = ref(false);
    const sending = ref(false);

    async function submit() {
        if (sending.value) return;
        formError.value = "";
        saved.value = false;
        errors.value = validatePasswordChange(values);
        if (Object.keys(errors.value).length) return;
        sending.value = true;
        try {
            await changePassword({
                currentPassword: values.currentPassword,
                newPassword: values.newPassword,
            });
            for (const name of Object.keys(values)) values[name] = "";
            saved.value = true;
        } catch (err) {
            if (err?.response?.status === 401) {
                // The server's own text ("Current password is wrong."), kept next to the field. Fields stay.
                errors.value = { currentPassword: messageOf(err) };
            } else {
                formError.value = messageOf(err);
            }
        } finally {
            sending.value = false;
        }
    }
</script>

<template>
    <section class="cm-account">
        <h1 class="h-anton cm-account-title">Profile</h1>
        <div class="cm-card cm-profile-card">
            <dl class="cm-profile-list">
                <div v-for="item in details" :key="item.key" class="cm-profile-item">
                    <dt class="label">{{ item.label }}</dt>
                    <dd :data-profile="item.key">{{ item.value }}</dd>
                </div>
            </dl>
        </div>
        <form
            class="cm-card cm-profile-card"
            novalidate
            :aria-busy="sending"
            @submit.prevent="submit"
        >
            <h2 class="h-anton cm-profile-subtitle">Change password</h2>
            <div v-for="field in fields" :key="field.name" class="cm-field">
                <label class="label" :for="`profile-${field.name}`">{{ field.label }}</label>
                <input
                    :id="`profile-${field.name}`"
                    v-model="values[field.name]"
                    type="password"
                    :autocomplete="field.autocomplete"
                    :aria-invalid="errors[field.name] ? 'true' : undefined"
                    :aria-describedby="
                        errors[field.name] ? `profile-${field.name}-error` : undefined
                    "
                />
                <p
                    v-if="errors[field.name]"
                    :id="`profile-${field.name}-error`"
                    class="cm-field-error"
                >
                    <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                    {{ errors[field.name] }}
                </p>
            </div>
            <!-- TODO(ECA-35): Kenneth confirms "Password changed." (success line, not drawn). -->
            <p v-if="saved" class="cm-alert cm-alert-success" role="status">
                <i class="bi bi-check-circle" aria-hidden="true"></i>
                Password changed.
            </p>
            <p v-if="formError" class="cm-banner-error" role="alert">
                <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                {{ formError }}
            </p>
            <button
                class="btn btn-primary cm-auth-submit"
                type="submit"
                :disabled="sending"
                :aria-busy="sending"
            >
                Save password
            </button>
        </form>
    </section>
</template>
