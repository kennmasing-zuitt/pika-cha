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

// auth.js errorHandler body.
export const serverError = {
    error: { message: "Internal Server Error", errorCode: "SERVER_ERROR", details: "boom" },
};
