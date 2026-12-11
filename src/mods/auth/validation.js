// Mirrors what the server (controllers/user.js registerUser) counts: mobileNo is exactly 11
// characters, password at least 8. The email is only checked for "not empty" so the server's
// own `Invalid email format` can reach the page.
export const MESSAGES = {
    firstName: "Enter your first name.",
    lastName: "Enter your last name.",
    email: "Enter your email.",
    mobileNo: "Enter an 11-digit mobile number.",
    password: "Password must be at least 8 characters.",
};

export function validateRegister(values) {
    const errors = {};
    for (const field of ["firstName", "lastName", "email"]) {
        if (!String(values[field] ?? "").trim()) errors[field] = MESSAGES[field];
    }
    if (String(values.mobileNo ?? "").length !== 11) errors.mobileNo = MESSAGES.mobileNo;
    if (String(values.password ?? "").length < 8) errors.password = MESSAGES.password;
    return errors;
}
