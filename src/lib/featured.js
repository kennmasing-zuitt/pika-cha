// The 3 newest active products by `createdOn` (newest first). A product with a missing or invalid date sorts
// last; equal dates keep the server's order. Fewer than 3 active products give fewer cards.
export function pickFeatured(products, count = 3) {
    const time = (product) => {
        const value = new Date(product.createdOn).getTime();
        return Number.isNaN(value) ? -Infinity : value;
    };
    return (products ?? [])
        .filter((product) => product.isActive !== false)
        .map((product, index) => ({ product, index, at: time(product) }))
        .sort((a, b) => (a.at === b.at ? a.index - b.index : b.at > a.at ? 1 : -1))
        .slice(0, count)
        .map((entry) => entry.product);
}
