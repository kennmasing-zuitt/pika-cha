import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import { lineSubtotal } from "../../lib/money.js";
import { useAuthStore } from "../auth/auth.store.js";
import { addToCart, getCart } from "./cart.api.js";

export const useCartStore = defineStore("cart", () => {
    const auth = useAuthStore();
    const cart = ref(null);

    // Total quantity over all lines. No cart (404) counts 0.
    const count = computed(() =>
        (cart.value?.cartItems ?? []).reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    );

    function clear() {
        cart.value = null;
    }

    // 404 = empty cart. Any other error keeps the cart we already have.
    async function load() {
        try {
            cart.value = await getCart();
        } catch {
            // keep the old cart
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

    return { cart, count, load, add, clear };
});
