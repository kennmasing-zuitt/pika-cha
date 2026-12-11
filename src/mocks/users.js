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
