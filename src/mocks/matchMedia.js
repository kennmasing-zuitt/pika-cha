// jsdom has no matchMedia. `mockDevice("dark" | "light")` installs one for unit tests and returns
// `setDevice(next)`, which changes the answer and fires the `change` listeners.
export function mockDevice(initial) {
    let dark = initial === "dark";
    const listeners = new Set();
    window.matchMedia = (query) => ({
        get matches() {
            return query.includes("dark") ? dark : !dark;
        },
        media: query,
        addEventListener: (type, fn) => type === "change" && listeners.add(fn),
        removeEventListener: (type, fn) => type === "change" && listeners.delete(fn),
    });
    return (next) => {
        dark = next === "dark";
        for (const fn of [...listeners]) fn({ matches: dark });
    };
}
