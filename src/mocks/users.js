// Fixtures shaped like pika-cha-server responses (controllers/user.js registerUser, auth.js errorHandler).
// The 201 body carries the password hash on the real server; here it is a dummy string.
export const registered201 = {
    message: "User registered successfully",
    user: {
        _id: "6650a1b2c3d4e5f607182940",
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        password: "DUMMY-HASH-NOT-A-REAL-HASH",
        isAdmin: false,
        mobileNo: "09171234567",
        __v: 0,
    },
};

export const badEmail400 = { message: "Invalid email format" };
export const badMobile400 = { message: "Mobile number is invalid" };
export const badPassword400 = { message: "Password must be atleast 8 characters long" };

// A missing field makes the server throw; auth.js errorHandler answers 500.
export const serverError500 = {
    error: { message: "Internal Server Error", errorCode: "SERVER_ERROR", details: "boom" },
};

// Log in (controllers/user.js loginUser) and details (getProfile). The token is a dummy string.
export const login200 = { message: "User logged in successfully", access: "DUMMY.ACCESS.TOKEN" };
export const wrongPassword401 = { message: "Incorrect email or password" };
export const noEmail404 = { message: "No email found" };
export const invalidEmail400 = { message: "Invalid email format" };
export const shopperDetails = {
    _id: "6650a1b2c3d4e5f607182951",
    firstName: "James",
    lastName: "Doe",
    email: "jamesdoe@mail.com",
    password: "",
    isAdmin: false,
    mobileNo: "09171234567",
    __v: 0,
};
export const adminDetails = {
    ...shopperDetails,
    _id: "6650a1b2c3d4e5f607182952",
    firstName: "Admin",
    lastName: "User",
    email: "admin@mail.com",
    isAdmin: true,
};
// auth.js verify: a bad token is 403 with the jsonwebtoken message.
export const badToken403 = { auth: "Failed", message: "invalid signature" };
export const userNotFound404 = { message: "User not found" };

// PATCH /users/update-password (controllers/user.js updatePassword): checked in this order, nothing changes on 401/400.
export const updatePassword200 = { message: "Password reset successfully" };
export const updatePassword401 = { message: "Current password is wrong." };
export const updatePassword400 = { message: "Password must be at least 8 characters long" };
