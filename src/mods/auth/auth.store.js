import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { fetchMe, login as loginRequest } from "./auth.api.js";

// The token lives in localStorage.token (src/api.js reads it for every request); `token` mirrors it.
const KEY = "token";
const GONE = new Set([401, 403, 404]);

export const useAuthStore = defineStore("auth", () => {
    const user = ref(null);
    const token = ref(localStorage.getItem(KEY));
    let restored = false;

    const isLoggedIn = computed(() => Boolean(user.value));
    const isAdmin = computed(() => user.value?.isAdmin === true);
    const role = computed(() => (!user.value ? "guest" : isAdmin.value ? "admin" : "shopper"));

    function clear() {
        localStorage.removeItem(KEY);
        token.value = null;
        user.value = null;
    }

    // Wrong email or password rejects before any token is saved. If the details call fails after
    // the token was saved, the token is removed again and the error is rethrown.
    async function login(credentials) {
        const access = await loginRequest(credentials);
        localStorage.setItem(KEY, access);
        token.value = access;
        try {
            user.value = await fetchMe();
        } catch (err) {
            clear();
            throw err;
        }
        restored = true;
        return user.value;
    }

    // Runs once per page load: with a stored token, load the user. An answer that says the token is
    // no good clears it; anything else (network, 5xx) keeps it and is retried on the next call.
    async function restore() {
        if (restored) return;
        const stored = localStorage.getItem(KEY);
        token.value = stored;
        if (!stored) {
            restored = true;
            return;
        }
        try {
            user.value = await fetchMe();
            restored = true;
        } catch (err) {
            if (GONE.has(err?.response?.status)) {
                clear();
                restored = true;
            }
        }
    }

    function logout() {
        clear();
        restored = true;
    }

    return { user, token, isLoggedIn, isAdmin, role, login, restore, logout };
});
