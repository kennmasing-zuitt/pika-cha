<script setup>
    import { reactive, ref } from "vue";
    import { RouterLink, useRoute, useRouter } from "vue-router";
    import heroBowl from "../../../assets/hero-bowl-light.jpg";
    import { messageOf } from "../../../lib/apiError.js";
    import { useAuthStore } from "../auth.store.js";
    import { validateLogin } from "../validation.js";

    const route = useRoute();
    const router = useRouter();
    const auth = useAuthStore();

    const fields = [
        { name: "email", label: "Email", type: "email", autocomplete: "username" },
        {
            name: "password",
            label: "Password",
            type: "password",
            autocomplete: "current-password",
        },
    ];

    const values = reactive({ email: "", password: "" });
    const errors = ref({});
    const banner = ref("");
    const sending = ref(false);
    // After Register: a success notice until the first submit.
    // TODO(ECA-11): Kenneth confirms the notice copy. Figma shows it; DESIGN.md → Copy does not list it.
    const registered = ref(route.query.registered === "1");

    // The server answers a wrong password with 401 and an unknown email with 404: one state for both.
    const WRONG = "Email or password is wrong.";

    async function submit() {
        if (sending.value) return;
        registered.value = false;
        banner.value = "";
        errors.value = validateLogin(values);
        if (Object.keys(errors.value).length) return;
        sending.value = true;
        try {
            const user = await auth.login({
                email: values.email.trim(),
                password: values.password,
            });
            // Home is the catalog for now (ECA-12).
            await router.push(user.isAdmin ? { name: "Admin" } : { name: "Home" });
        } catch (err) {
            const status = err?.response?.status;
            banner.value = status === 401 || status === 404 ? WRONG : messageOf(err);
        } finally {
            sending.value = false;
        }
    }
</script>

<template>
    <section class="cm-auth" :data-state="registered ? 'registered' : undefined">
        <div class="cm-auth-art" aria-hidden="true">
            <img :src="heroBowl" alt="" />
        </div>
        <div class="cm-auth-form">
            <h1 class="h-anton cm-auth-title">Log in</h1>
            <form novalidate :aria-busy="sending" @submit.prevent="submit">
                <p v-if="banner" class="cm-alert" role="alert">
                    <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                    {{ banner }}
                </p>
                <p v-else-if="registered" class="cm-alert cm-alert-success" role="status">
                    <i class="bi bi-check-circle" aria-hidden="true"></i>
                    Account created. Log in to start shopping.
                </p>
                <div class="cm-auth-fields">
                    <div v-for="field in fields" :key="field.name" class="cm-field">
                        <label class="label" :for="`login-${field.name}`">{{ field.label }}</label>
                        <input
                            :id="`login-${field.name}`"
                            v-model="values[field.name]"
                            :type="field.type"
                            :autocomplete="field.autocomplete"
                            :aria-invalid="errors[field.name] ? 'true' : undefined"
                            :aria-describedby="
                                errors[field.name] ? `login-${field.name}-error` : undefined
                            "
                        />
                        <p
                            v-if="errors[field.name]"
                            :id="`login-${field.name}-error`"
                            class="cm-field-error"
                        >
                            <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                            {{ errors[field.name] }}
                        </p>
                    </div>
                </div>
                <button
                    class="btn btn-primary cm-auth-submit"
                    type="submit"
                    :disabled="sending"
                    :aria-busy="sending"
                >
                    Log in
                </button>
            </form>
            <p class="cm-auth-switch">
                New here?
                <RouterLink class="label" :to="{ name: 'Register' }">Register</RouterLink>
            </p>
        </div>
    </section>
</template>
