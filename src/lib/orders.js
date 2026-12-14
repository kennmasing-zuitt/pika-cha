// Turns GET /orders/all-orders into what the Orders view shows: one group per user email, each with its
// orders newest first; groups are ordered by their newest order. Item names come from `productsById`
// (GET /products/all); a product missing there has `name: null` and the view shows "Couldn't load this item".
// An order whose user no longer exists (`user: null`) goes into one group with `email: null`.
export function groupOrdersByUser(orders, productsById) {
    const groups = new Map();
    for (const order of orders ?? []) {
        const key = order.user?.email ?? null;
        if (!groups.has(key)) {
            const user = order.user ?? null;
            groups.set(key, {
                email: key,
                name: user ? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() : "",
                orders: [],
            });
        }
        groups.get(key).orders.push({
            id: order._id,
            orderedOn: order.orderedOn,
            totalPrice: order.totalPrice,
            items: (order.productsOrdered ?? []).map((item) => ({
                productId: item.productId,
                name: productsById?.get?.(item.productId)?.name ?? null,
                quantity: item.quantity,
                subtotal: item.subtotal,
            })),
        });
    }
    const time = (order) => new Date(order.orderedOn).getTime() || 0;
    const list = [...groups.values()];
    for (const group of list) group.orders.sort((a, b) => time(b) - time(a));
    list.sort((a, b) => time(b.orders[0]) - time(a.orders[0]));
    return list;
}
