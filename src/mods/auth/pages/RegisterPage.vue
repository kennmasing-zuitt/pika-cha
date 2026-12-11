<script setup>
    import { reactive, ref } from "vue";
    import { RouterLink, useRouter } from "vue-router";
    import heroBowl from "../../../assets/hero-bowl-light.jpg";
    import { messageOf } from "../../../lib/apiError.js";
    import { register } from "../auth.api.js";
    import { validateRegister } from "../validation.js";

    const router = useRouter();

    // Five fields go to the server. The sixth, Confirm password (Figma; Kenneth 2026-12-11), is
    // checked in the browser only and is never sent.
    const fields = [
        { name: "firstName", label: "First name", type: "text", autocomplete: "given-name" },
        { name: "lastName", label: "Last name", type: "text", autocomplete: "family-name" },
        { name: "email", label: "Email", type: "email", autocomplete: "email" },
        {
            name: "mobileNo",
            label: "Mobile number",
            type: "tel",
            autocomplete: "tel",
            inputmode: "numeric",
        },
        { name: "password", label: "Password", type: "password", autocomplete: "new-password" },
        {
            name: "passwordConfirm",
            label: "Confirm password",
            type: "password",
            autocomplete: "new-password",
        },
    ];
    const half = new Set(["firstName", "lastName"]);

    const values = reactive({
        firstName: "",
        lastName: "",
        email: "",
        mobileNo: "",
        password: "",
        passwordConfirm: "",
    });
    const errors = ref({});
    const serverError = ref("");
    const sending = ref(false);

    async function submit() {
        if (sending.value) return;
        serverError.value = "";
        errors.value = validateRegister(values);
        if (Object.keys(errors.value).length) return;
        sending.value = true;
        try {
            await register({
                firstName: values.firstName.trim(),
                lastName: values.lastName.trim(),
                email: values.email.trim(),
                mobileNo: values.mobileNo,
                password: values.password,
            });
            for (const name of Object.keys(values)) values[name] = "";
            await router.push({ name: "Login", query: { registered: "1" } });
        } catch (err) {
            serverError.value = messageOf(err);
        } finally {
            sending.value = false;
        }
    }
</script>

<template>
    <section class="cm-auth">
        <div class="cm-auth-art" aria-hidden="true">
            <img :src="heroBowl" alt="" />
        </div>
        <div class="cm-auth-form">
            <h1 class="h-anton cm-auth-title">Register</h1>
            <p class="cm-auth-lead">Create an account.</p>
            <form novalidate :aria-busy="sending" @submit.prevent="submit">
                <div class="cm-auth-fields">
                    <div
                        v-for="field in fields"
                        :key="field.name"
                        class="cm-field"
                        :class="{ 'cm-field-half': half.has(field.name) }"
                    >
                        <label class="label" :for="`register-${field.name}`">{{
                            field.label
                        }}</label>
                        <input
                            :id="`register-${field.name}`"
                            v-model="values[field.name]"
                            :type="field.type"
                            :autocomplete="field.autocomplete"
                            :inputmode="field.inputmode"
                            :aria-invalid="errors[field.name] ? 'true' : undefined"
                            :aria-describedby="
                                errors[field.name] ? `register-${field.name}-error` : undefined
                            "
                        />
                        <p
                            v-if="errors[field.name]"
                            :id="`register-${field.name}-error`"
                            class="cm-field-error"
                        >
                            <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                            {{ errors[field.name] }}
                        </p>
                    </div>
                </div>
                <p v-if="serverError" class="cm-banner-error" role="alert">
                    <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
                    {{ serverError }}
                </p>
                <button
                    class="btn btn-primary cm-auth-submit"
                    type="submit"
                    :disabled="sending"
                    :aria-busy="sending"
                >
                    Create account
                </button>
            </form>
            <p class="cm-auth-switch">
                Already have an account?
                <RouterLink class="label" :to="{ name: 'Login' }">Log in</RouterLink>
            </p>
        </div>
    </section>
</template>
