// Fixtures shaped like pika-cha-server responses (controllers/order.js getAllOrders, controllers/user.js
// getAllUsers / setAsAdmin). Names and e-mails are made up.
import { activeProducts } from "./products.js";

const [uji, kyoto] = activeProducts;

export const allOrders200 = {
    orders: [
        {
            _id: "6650a1b2c3d4e5f607182a01",
            userId: "6650a1b2c3d4e5f607182b01",
            productsOrdered: [
                { productId: uji._id, quantity: 2, subtotal: 3600 },
                { productId: kyoto._id, quantity: 1, subtotal: 1200 },
            ],
            totalPrice: 4800,
            orderedOn: "2026-12-13T09:00:00.000Z",
            status: "Pending",
            user: { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace" },
        },
        {
            _id: "6650a1b2c3d4e5f607182a02",
            userId: "6650a1b2c3d4e5f607182b02",
            productsOrdered: [{ productId: kyoto._id, quantity: 3, subtotal: 3600 }],
            totalPrice: 3600,
            orderedOn: "2026-12-14T10:30:00.000Z",
            status: "Pending",
            user: { email: "alex@example.com", firstName: "Alex", lastName: "Rivera" },
        },
        {
            _id: "6650a1b2c3d4e5f607182a03",
            userId: "6650a1b2c3d4e5f607182b01",
            productsOrdered: [{ productId: uji._id, quantity: 1, subtotal: 1800 }],
            totalPrice: 1800,
            orderedOn: "2026-12-12T07:15:00.000Z",
            status: "Pending",
            user: { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace" },
        },
        {
            _id: "6650a1b2c3d4e5f607182a04",
            userId: "6650a1b2c3d4e5f607182b99",
            productsOrdered: [{ productId: uji._id, quantity: 1, subtotal: 1800 }],
            totalPrice: 1800,
            orderedOn: "2026-12-01T07:15:00.000Z",
            status: "Pending",
            user: null,
        },
    ],
};

export const noOrders200 = { orders: [] };

// GET /users/all (admin): never a password.
export const allUsers200 = {
    users: [
        {
            _id: "6650a1b2c3d4e5f607182b00",
            firstName: "Kenneth",
            lastName: "Masing",
            email: "kenneth@example.com",
            isAdmin: true,
        },
        {
            _id: "6650a1b2c3d4e5f607182b01",
            firstName: "Ada",
            lastName: "Lovelace",
            email: "ada@example.com",
            isAdmin: false,
        },
        {
            _id: "6650a1b2c3d4e5f607182b02",
            firstName: "Alex",
            lastName: "Rivera",
            email: "alex@example.com",
            isAdmin: false,
        },
    ],
};

export const noUsers200 = { users: [] };

// PATCH /users/:id/set-as-admin -> 200 { message, user }; a second call answers 200 "User is already an admin".
export const madeAdmin200 = {
    message: "User updated as admin successfully",
    user: { ...allUsers200.users[1], isAdmin: true },
};
export const alreadyAdmin200 = {
    message: "User is already an admin",
    user: { ...allUsers200.users[0], password: "" },
};
export const adminUserNotFound404 = { message: "User not found" };
export const invalidUserId400 = { message: "Invalid user ID" };

// GET /orders/my-orders (shopper): the caller's orders, oldest first as stored; none = 404.
export const myOrders200 = {
    orders: [
        {
            _id: "6650a1b2c3d4e5f607182c01",
            userId: "6650a1b2c3d4e5f607182951",
            productsOrdered: [{ productId: uji._id, quantity: 1, subtotal: 1800 }],
            totalPrice: 1800,
            orderedOn: "2026-12-12T07:15:00.000Z",
            status: "Pending",
        },
        {
            _id: "6650a1b2c3d4e5f607182c02",
            userId: "6650a1b2c3d4e5f607182951",
            productsOrdered: [
                { productId: uji._id, quantity: 2, subtotal: 3600 },
                { productId: kyoto._id, quantity: 1, subtotal: 1200 },
            ],
            totalPrice: 4800,
            orderedOn: "2026-12-14T10:30:00.000Z",
            status: "Pending",
        },
    ],
};
export const myOrders404 = { message: "No orders found" };
