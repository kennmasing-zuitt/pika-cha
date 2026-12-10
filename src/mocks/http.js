// A fake axios adapter for unit tests: `fakeAdapter({ "GET /products/active": { status: 200, data } })`.
// It answers like axios does: 2xx resolves, anything else rejects with `error.response`.
export function fakeAdapter(routes, calls = []) {
    return async (config) => {
        const key = `${config.method.toUpperCase()} ${config.url}`;
        calls.push(key);
        const route = routes[key] ?? { status: 404, data: { message: "Page not found" } };
        const response = {
            status: route.status,
            statusText: String(route.status),
            data: route.data,
            headers: {},
            config,
        };
        if (route.status >= 200 && route.status < 300) return response;
        const error = new Error(`Request failed with status code ${route.status}`);
        error.isAxiosError = true;
        error.response = response;
        throw error;
    };
}

// A request that never answers, to look at the loading state.
export function pendingAdapter() {
    return () => new Promise(() => {});
}
