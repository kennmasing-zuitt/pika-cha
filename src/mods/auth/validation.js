// Mirrors what the server (controllers/user.js registerUser) counts: mobileNo is exactly 11
// characters, password at least 8. The email is only checked for "not empty" so the server's
// own `Invalid email format` can reach the page. `passwordConfirm` is checked here only (Figma's
// sixth field, Kenneth 2026-12-11): the server never receives it.
export const MESSAGES = {
    firstName: "Enter your first name.",
    lastName: "Enter your last name.",
    email: "Enter your email.",
    mobileNo: "Enter an 11-digit mobile number.",
    password: "Password must be at least 8 characters.",
    passwordConfirm: "Passwords don't match.",
};

export function validateRegister(values) {
    const errors = {};
    for (const field of ["firstName", "lastName", "email"]) {
        if (!String(values[field] ?? "").trim()) errors[field] = MESSAGES[field];
    }
    if (String(values.mobileNo ?? "").length !== 11) errors.mobileNo = MESSAGES.mobileNo;
    if (String(values.password ?? "").length < 8) errors.password = MESSAGES.password;
    if (
        String(values.passwordConfirm ?? "") !== String(values.password ?? "") ||
        !values.passwordConfirm
    ) {
        errors.passwordConfirm = MESSAGES.passwordConfirm;
    }
    return errors;
}

// Log in: both fields are required, because the server throws (500) when one is missing. The email
// format is left to the server (400 `Invalid email format`).
export const LOGIN_MESSAGES = {
    email: "Enter your email.",
    password: "Enter your password.",
};

export function validateLogin(values) {
    const errors = {};
    if (!String(values.email ?? "").trim()) errors.email = LOGIN_MESSAGES.email;
    if (!String(values.password ?? "")) errors.password = LOGIN_MESSAGES.password;
    return errors;
}

// Change password (Profile, ECA-35). The server checks the current password first, then the new one (>= 8).
// `confirm` is checked here only: the server never receives it.
export const PASSWORD_CHANGE_MESSAGES = {
    currentPassword: "Enter your current password.",
    newPassword: "Use 8 or more characters.",
    confirm: "Passwords don't match.",
};

export function validatePasswordChange(values) {
    const errors = {};
    const next = String(values.newPassword ?? "");
    if (!String(values.currentPassword ?? "")) {
        errors.currentPassword = PASSWORD_CHANGE_MESSAGES.currentPassword;
    }
    if (next.length < 8) errors.newPassword = PASSWORD_CHANGE_MESSAGES.newPassword;
    if (String(values.confirm ?? "") !== next || !values.confirm) {
        errors.confirm = PASSWORD_CHANGE_MESSAGES.confirm;
    }
    return errors;
}
