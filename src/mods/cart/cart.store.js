import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import { messageOf } from "../../lib/apiError.js";
import { lineSubtotal } from "../../lib/money.js";
import { useAuthStore } from "../auth/auth.store.js";
import {
    addToCart,
    checkoutRequest,
    clearCartRequest,
    getCart,
    removeFromCart,
    updateCartQuantity,
} from "./cart.api.js";

export const useCartStore = defineStore("cart", () => {
    const auth = useAuthStore();
    const cart = ref(null);
    // loaded: the first load finished (200 or 404). error: message of a failed load; the old cart stays.
    const loaded = ref(false);
    const loading = ref(false);
    const error = ref("");
    // updating: productId whose quantity request is running, "" when none. rowErrors: productId ->
    // server message of that line's last failed change.
    const updating = ref("");
    const rowErrors = ref({});
    // clearing: the clear-cart request is running. clearError: server message of its last failure.
    const clearing = ref(false);
    const clearError = ref("");
    // checkingOut: the checkout transaction (POST, clear, reload) is running. checkoutError: server message
    // of its last failure.
    const checkingOut = ref(false);
    const checkoutError = ref("");

    // Total quantity over all lines. No cart (404) counts 0.
    const count = computed(() =>
        (cart.value?.cartItems ?? []).reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    );

    // Quantity of one product already in the cart (0 when it is not there).
    function quantityOf(productId) {
        const line = (cart.value?.cartItems ?? []).find((item) => item.productId === productId);
        return Number(line?.quantity || 0);
    }

    function clear() {
        cart.value = null;
        loaded.value = false;
        loading.value = false;
        error.value = "";
        updating.value = "";
        rowErrors.value = {};
        clearing.value = false;
        clearError.value = "";
        checkingOut.value = false;
        checkoutError.value = "";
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

    // Changes one line's quantity. Only a whole number >= 1 is sent, one request at a time. The 200
    // answer (updatedCart) is the new cart: the server did the subtotal and total, we never recompute.
    // load() then runs inside the same busy window so a late GET can't overwrite a newer answer.
    // On an error the old cart stays and the message goes under that line.
    async function setQuantity(productId, newQuantity) {
        if (!Number.isInteger(newQuantity) || newQuantity < 1) return false;
        if (updating.value || checkingOut.value) return false;
        updating.value = productId;
        try {
            const body = await updateCartQuantity({ productId, newQuantity });
            if (body?.updatedCart) cart.value = body.updatedCart;
            const rest = { ...rowErrors.value };
            delete rest[productId];
            rowErrors.value = rest;
            await load();
            return true;
        } catch (err) {
            rowErrors.value = { ...rowErrors.value, [productId]: messageOf(err) };
            return false;
        } finally {
            updating.value = "";
        }
    }

    // Removes one line. One request at a time. The 200 answer (updatedCart) is the new cart; load()
    // runs inside the same busy window, like setQuantity. On an error the old cart stays and the
    // message goes under that line.
    async function remove(productId) {
        if (updating.value || checkingOut.value) return false;
        updating.value = productId;
        try {
            const body = await removeFromCart(productId);
            if (body?.updatedCart) cart.value = body.updatedCart;
            const rest = { ...rowErrors.value };
            delete rest[productId];
            rowErrors.value = rest;
            await load();
            return true;
        } catch (err) {
            rowErrors.value = { ...rowErrors.value, [productId]: messageOf(err) };
            return false;
        } finally {
            updating.value = "";
        }
    }

    // Empties the cart: one PUT, never repeated while it runs or while a line is changing. 200 gives the
    // emptied cart; 404 ("No items in cart." / "Cart not found.") means it was empty already, not an
    // error. load() runs inside the same busy window so the count follows the server. On any other
    // error the old cart stays and the message goes to clearError.
    async function emptyCart() {
        if (clearing.value || updating.value || checkingOut.value) return false;
        clearing.value = true;
        clearError.value = "";
        try {
            try {
                const body = await clearCartRequest();
                cart.value = body?.cart ?? null;
            } catch (err) {
                if (err?.response?.status !== 404) throw err;
                cart.value = null;
            }
            await load();
            return true;
        } catch (err) {
            clearError.value = messageOf(err);
            return false;
        } finally {
            clearing.value = false;
        }
    }

    // Checkout: one transaction, owned here so no remount can start a second one. The POST is sent once.
    // After a 201 the order exists: the cart is cleared once (a failing clear is swallowed, the order is
    // still placed) and reloaded, and checkout is never sent again. Returns { ok: true, order } where order
    // is the cart as it was when CHECK OUT was clicked, or { ok: false, status } with checkoutError set
    // (status: the HTTP status of the refusal, e.g. 400 when an item is no longer for sale). A 404 means
    // the server has nothing to check out: the cart is reloaded to match. Other errors keep the old cart.
    async function checkout() {
        const lines = cart.value?.cartItems ?? [];
        if (checkingOut.value || clearing.value || updating.value || lines.length === 0) {
            return { ok: false };
        }
        checkingOut.value = true;
        checkoutError.value = "";
        // Plain copy (JSON data): the cart ref changes after the clear, the order must not.
        const order = JSON.parse(
            JSON.stringify({ cartItems: lines, totalPrice: cart.value?.totalPrice ?? 0 }),
        );
        try {
            try {
                await checkoutRequest();
            } catch (err) {
                checkoutError.value = messageOf(err);
                if (err?.response?.status === 404) await load();
                return { ok: false, status: err?.response?.status };
            }
            try {
                const body = await clearCartRequest();
                cart.value = body?.cart ?? null;
            } catch (err) {
                if (err?.response?.status === 404) cart.value = null;
            }
            await load();
            return { ok: true, order };
        } finally {
            checkingOut.value = false;
        }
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

    return {
        cart,
        count,
        quantityOf,
        loaded,
        loading,
        error,
        updating,
        rowErrors,
        clearing,
        clearError,
        checkingOut,
        checkoutError,
        load,
        add,
        setQuantity,
        remove,
        emptyCart,
        checkout,
        clear,
    };
});
