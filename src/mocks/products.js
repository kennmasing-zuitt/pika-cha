// Fixtures shaped like pika-cha-server responses (models/Product.js, controllers/product.js).
export const activeProducts = [
    {
        _id: "6650a1b2c3d4e5f607182931",
        name: "Ceremonial Uji 30g",
        description: "Stone-ground first harvest.",
        price: 1800,
        isActive: true,
        createdOn: "2026-12-01T08:00:00.000Z",
        __v: 0,
    },
    {
        _id: "6650a1b2c3d4e5f607182932",
        name: "Premium Kyoto 100g",
        description: "Everyday whisking grade.",
        price: 1200,
        isActive: true,
        createdOn: "2026-12-01T08:05:00.000Z",
        __v: 0,
    },
];

// ECA-35 Featured: five active products with distinct createdOn, listed oldest first like the server does.
// The newest three are Newest, Second, Third.
export const featuredProducts = [
    {
        ...activeProducts[0],
        _id: "6650a1b2c3d4e5f607182951",
        name: "Oldest",
        createdOn: "2026-11-01T08:00:00.000Z",
    },
    {
        ...activeProducts[0],
        _id: "6650a1b2c3d4e5f607182952",
        name: "Third",
        createdOn: "2026-12-03T08:00:00.000Z",
    },
    {
        ...activeProducts[0],
        _id: "6650a1b2c3d4e5f607182953",
        name: "Newest",
        createdOn: "2026-12-13T08:00:00.000Z",
    },
    {
        ...activeProducts[0],
        _id: "6650a1b2c3d4e5f607182954",
        name: "Second",
        createdOn: "2026-12-10T08:00:00.000Z",
    },
    {
        ...activeProducts[0],
        _id: "6650a1b2c3d4e5f607182955",
        name: "Older",
        createdOn: "2026-11-20T08:00:00.000Z",
    },
];

// auth.js errorHandler body.
export const serverError = {
    error: { message: "Internal Server Error", errorCode: "SERVER_ERROR", details: "boom" },
};

// An archived product: GET /products/active never lists it, GET /products/:id still answers 200.
export const archivedProduct = {
    _id: "6650a1b2c3d4e5f607182933",
    name: "Retired Harvest 50g",
    description: "No longer sold.",
    price: 900,
    isActive: false,
    unavailableReason: null,
    createdOn: "2026-11-20T08:00:00.000Z",
    __v: 0,
};

// ECA-30: inactive products carry unavailableReason (models/Product.js). null = switched off with no reason (the
// admin switch sends none, as archivedProduct above); "out_of_stock" / "discontinued" come from PATCH .../archive { reason }.
export const outOfStockProduct = {
    ...archivedProduct,
    _id: "6650a1b2c3d4e5f6071829a1",
    name: "Winter Reserve 30g",
    unavailableReason: "out_of_stock",
};
export const discontinuedProduct = {
    ...archivedProduct,
    _id: "6650a1b2c3d4e5f6071829a2",
    name: "Old Harvest 50g",
    unavailableReason: "discontinued",
};

// GET /products/all (admin): every product, active or not, in the server's order.
export const allProducts = [...activeProducts, archivedProduct];

// middleware verifyAdmin: a signed-in shopper gets 403.
export const forbidden403 = { auth: "Failed", message: "Action Forbidden" };

// GET /products/:productId -> 200 product.
export const oneProduct = activeProducts[0];

// controllers/product.js: bad id -> 400, no such id -> 404 (both `{ error: "text" }`).
export const invalidIdError = { error: "Invalid product ID" };
export const notFoundError = { error: "Product not found" };

// POST /products -> 201 the new product (controllers/product.js createProduct).
export const createdProduct201 = {
    _id: "6650a1b2c3d4e5f607182934",
    name: "Gyokuro 40g",
    description: "Shaded for three weeks.",
    price: 2400,
    isActive: true,
    createdOn: "2026-12-11T09:00:00.000Z",
    __v: 0,
};

// POST /products 400 bodies, checked in this order by the server.
export const nameRequired400 = { error: "Name must be a non-empty string" };
export const descriptionRequired400 = { error: "Description must be a non-empty string" };
// Negative or non-number price (utils/validators.js; TODO(ECA-34) there). ECA-34S: price 0 has its own line.
export const priceInvalid400 = { error: "Price must be a non-negative number" };
export const priceZero400 = { error: "Price must be more than 0." };

// PATCH /products/:productId/update -> 200 (controllers/product.js updateProduct): no product in the body.
export const updated200 = { success: true, message: "Product updated successfully" };

// PATCH /products/:productId/archive and /activate -> 200 (controllers/product.js): no product in the body.
export const archived200 = { success: true, message: "Product archived successfully" };
export const alreadyArchived200 = {
    message: "Product already archived",
    archivedProduct: archivedProduct,
};
export const activated200 = { success: true, message: "Product activated successfully" };
export const alreadyActive200 = {
    message: "Product already active",
    activateProduct: activeProducts[0],
};
// activate's 404 answers { message }, archive's answers { error } (notFoundError).
export const activateNotFound404 = { message: "Product not found" };
// archive / activate do not validate the id: a malformed one reaches Mongoose and the errorHandler answers 500.
export const castError500 = {
    error: {
        message:
            'Cast to ObjectId failed for value "abc" (type string) at path "_id" for model "Product"',
        errorCode: "SERVER_ERROR",
        details: null,
    },
};
