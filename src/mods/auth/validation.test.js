import { describe, expect, it } from "vitest";
import {
    LOGIN_MESSAGES,
    MESSAGES,
    PASSWORD_CHANGE_MESSAGES,
    validateLogin,
    validatePasswordChange,
    validateRegister,
} from "./validation.js";

const valid = {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    mobileNo: "09171234567",
    password: "abcdefgh",
    passwordConfirm: "abcdefgh",
};

describe("validateRegister", () => {
    it("accepts a valid set", () => {
        expect(validateRegister(valid)).toEqual({});
    });

    it.each([
        ["10", "0917123456"],
        ["12", "091712345678"],
        ["0", ""],
    ])("rejects a mobile number of %s characters", (_, mobileNo) => {
        expect(validateRegister({ ...valid, mobileNo })).toEqual({ mobileNo: MESSAGES.mobileNo });
    });

    it("accepts exactly 11 characters", () => {
        expect(validateRegister({ ...valid, mobileNo: "12345678901" })).toEqual({});
    });

    it("rejects a password of 7 characters and accepts 8", () => {
        expect(
            validateRegister({ ...valid, password: "abcdefg", passwordConfirm: "abcdefg" }),
        ).toEqual({ password: MESSAGES.password });
        expect(validateRegister({ ...valid, password: "abcdefgh" })).toEqual({});
    });

    it("requires every field, ignoring spaces around names and email", () => {
        const errors = validateRegister({
            firstName: " ",
            lastName: "",
            email: "  ",
            mobileNo: "",
            password: "",
            passwordConfirm: "",
        });
        expect(Object.keys(errors).sort()).toEqual(
            ["email", "firstName", "lastName", "mobileNo", "password", "passwordConfirm"].sort(),
        );
    });

    it("asks for a confirm password that matches", () => {
        expect(validateRegister({ ...valid, passwordConfirm: "abcdefgX" })).toEqual({
            passwordConfirm: MESSAGES.passwordConfirm,
        });
        expect(validateRegister({ ...valid, passwordConfirm: "" })).toEqual({
            passwordConfirm: MESSAGES.passwordConfirm,
        });
    });

    it("leaves the email format to the server", () => {
        expect(validateRegister({ ...valid, email: "not-an-email" })).toEqual({});
    });
});

describe("validateLogin", () => {
    it("accepts an email and a password", () => {
        expect(validateLogin({ email: "ada@example.com", password: "x" })).toEqual({});
    });

    it("asks for both when empty or blank", () => {
        expect(validateLogin({ email: "", password: "" })).toEqual(LOGIN_MESSAGES);
        expect(validateLogin({ email: "   ", password: "" })).toEqual(LOGIN_MESSAGES);
        expect(validateLogin({})).toEqual(LOGIN_MESSAGES);
    });

    it("leaves the email format to the server", () => {
        expect(validateLogin({ email: "nope", password: "abcdefgh" })).toEqual({});
    });
});

describe("validatePasswordChange", () => {
    const ok = { currentPassword: "oldpass12", newPassword: "longenough1", confirm: "longenough1" };

    it("accepts a current password, a new one of 8 or more and a matching confirm", () => {
        expect(validatePasswordChange(ok)).toEqual({});
        expect(
            validatePasswordChange({ ...ok, newPassword: "12345678", confirm: "12345678" }),
        ).toEqual({});
    });

    it("asks for the current password when it is empty", () => {
        expect(validatePasswordChange({ ...ok, currentPassword: "" })).toEqual({
            currentPassword: PASSWORD_CHANGE_MESSAGES.currentPassword,
        });
    });

    it("rejects a new password of 7 characters (and a confirm that matches it is fine)", () => {
        expect(
            validatePasswordChange({ ...ok, newPassword: "1234567", confirm: "1234567" }),
        ).toEqual({
            newPassword: PASSWORD_CHANGE_MESSAGES.newPassword,
        });
    });

    it("rejects a confirm that differs or is empty", () => {
        expect(validatePasswordChange({ ...ok, confirm: "longenough2" })).toEqual({
            confirm: PASSWORD_CHANGE_MESSAGES.confirm,
        });
        expect(validatePasswordChange({ ...ok, newPassword: "", confirm: "" })).toEqual({
            newPassword: PASSWORD_CHANGE_MESSAGES.newPassword,
            confirm: PASSWORD_CHANGE_MESSAGES.confirm,
        });
    });

    it("copes with missing values", () => {
        expect(Object.keys(validatePasswordChange({}))).toEqual([
            "currentPassword",
            "newPassword",
            "confirm",
        ]);
    });
});
