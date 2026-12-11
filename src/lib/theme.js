// The one place for theme logic. The inline script in index.html repeats the first-paint part
// (saved choice, else device) because it must run before the bundle; themeScript.test.js keeps
// the two in step.
import { computed, ref } from "vue";

export const THEME_KEY = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

const theme = ref("light");
let stopFollowing = null;

// Only "light" or "dark" count; anything else (or blocked storage) is no choice.
export function readSaved() {
    try {
        const value = localStorage.getItem(THEME_KEY);
        return value === "light" || value === "dark" ? value : null;
    } catch {
        return null;
    }
}

function save(value) {
    try {
        localStorage.setItem(THEME_KEY, value);
    } catch {
        // storage blocked: the choice lasts until reload
    }
}

export function deviceTheme() {
    return window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

export function applyTheme(value) {
    theme.value = value;
    document.documentElement.dataset.theme = value;
}

// Call once before mount. Saved choice wins, else the device; with no saved choice it also
// follows later device changes.
export function initTheme() {
    stopFollowing?.();
    stopFollowing = null;
    applyTheme(readSaved() ?? deviceTheme());
    const media = window.matchMedia?.(DARK_QUERY);
    if (!media?.addEventListener) return;
    const follow = () => {
        if (readSaved() === null) applyTheme(deviceTheme());
    };
    media.addEventListener("change", follow);
    stopFollowing = () => media.removeEventListener("change", follow);
}

export function useTheme() {
    const isDark = computed(() => theme.value === "dark");
    function toggle() {
        const next = isDark.value ? "light" : "dark";
        applyTheme(next);
        save(next);
    }
    return { theme, isDark, toggle };
}
