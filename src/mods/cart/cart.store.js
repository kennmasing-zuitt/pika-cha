import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import { messageOf } from "../../lib/apiError.js";
import { lineSubtotal } from "../../lib/money.js";
import { useAuthStore } from "../auth/auth.store.js";
import { addToCart, getCart } from "./cart.api.js";

export const useCartStore = defineStore("cart", () => {
    const auth = useAuthStore();
    const cart = ref(null);
    // loaded: the first load finished (200 or 404). error: message of a failed load; the old cart stays.
    const loaded = ref(false);
    const loading = ref(false);
    const error = ref("");

    // Total quantity over all lines. No cart (404) counts 0.
    const count = computed(() =>
        (cart.value?.cartItems ?? []).reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    );

    function clear() {
        cart.value = null;
        loaded.value = false;
        loading.value = false;
        error.value = "";
    }

    // 404 = empty cart. Any other error keeps the cart we already have.
    async function load() {
        loading.value = true;
        try {
            cart.value = await getCart();
            error.value = "";
        } catch (err) {
            error.value = messageOf(err);
        } finally {
            loaded.value = true;
            loading.value = false;
        }
    }

    // Sends quantity x price as the subtotal. The server answer is the new cart; a later load()
    // runs in the background so the count follows the server, not our own sum.
    async function add(product, quantity) {
        const body = await addToCart({
            productId: product._id,
            quantity,
            subtotal: lineSubtotal(quantity, product.price),
        });
        if (body?.cart) cart.value = body.cart;
        await load();
        return body;
    }

    // Shoppers have a cart. Admins and guests never call cart routes (the server answers 403).
    // This covers login, restore on page load and logout.
    watch(
        () => auth.role,
        (role) => {
            if (role === "shopper") load();
            else clear();
        },
        { immediate: true },
    );

    return { cart, count, loaded, loading, error, load, add, clear };
});
