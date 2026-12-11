// verify project layer for pika-cha (client). Shared core: core.mjs / cli.mjs (verify-core v1).
//
// `up` runs the whole local stack, nothing shared and nothing deployed:
//   private mongod (.verify/mongo) -> seed -> pika-cha-server (read-only checkout, env vars only)
//   -> two fixture products through the API -> the client built against that API and served on
//   http://localhost:5173 (the only client origin the server's CORS allows besides :8000).
// stack.mjs supervises those four processes as ONE process group; this file owns that group
// until `up` has finished, and kills it on every failure path (error, signal, non-zero exit).
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, connect } from "node:net";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
    VerifyError,
    findChrome,
    freePort,
    isAlive,
    sleep,
    sourceRevision,
    widths,
} from "./core.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dir = join(root, ".verify");
const BASE = "http://localhost:5173/";
const OUT_DIR = join(dir, "dist");
const stackFile = join(dir, "stack.json");
const buildFile = join(dir, "build.json");
const pgidFile = join(dir, "stack-pgid");
const profileDir = join(dir, "chrome-profile");
const SERVER_DIR = resolve(process.env.PIKA_CHA_SERVER ?? join(root, "..", "pika-cha-server"));
const HERO = "Stone-ground, one bowl at a time.";
const FOOTER = "Matcha from Uji and Kyoto. Shipped worldwide.";
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

// ---------- helpers ----------

function digestOf(folder) {
    const hash = createHash("sha256");
    const walk = (current) => {
        for (const name of readdirSync(current).sort()) {
            const path = join(current, name);
            if (statSync(path).isDirectory()) walk(path);
            else hash.update(relative(folder, path)).update(readFileSync(path));
        }
    };
    if (existsSync(folder)) walk(folder);
    return hash.digest("hex").slice(0, 16);
}

function findMongod() {
    if (process.env.MONGOD_BIN && existsSync(process.env.MONGOD_BIN)) return process.env.MONGOD_BIN;
    const opt = join(homedir(), ".local", "opt");
    if (existsSync(opt)) {
        for (const name of readdirSync(opt)
            .filter((n) => n.startsWith("mongodb"))
            .sort()
            .reverse()) {
            const bin = join(opt, name, "bin", "mongod");
            if (existsSync(bin)) return bin;
        }
    }
    try {
        return execFileSync("which", ["mongod"]).toString().trim();
    } catch {
        return null;
    }
}

const portOpen = (port, host) =>
    new Promise((done) => {
        const socket = connect({ port, host });
        socket.once("connect", () => (socket.destroy(), done(true)));
        socket.once("error", () => done(false));
    });

const portFree = (port) =>
    new Promise((done) => {
        const server = createServer();
        server.once("error", () => done(false));
        server.listen(port, "127.0.0.1", () => server.close(() => done(true)));
    });

// The server's seed.js holds the seed logins; read them here, never print them.
function seedLogin(role) {
    const email = role === "admin" ? "admin@mail.com" : "jamesdoe@mail.com";
    const source = readFileSync(join(SERVER_DIR, "seed.js"), "utf8");
    const pattern = new RegExp(`email: '${email.replace(".", "\\.")}',\\s*password: '([^']+)'`);
    const password = pattern.exec(source)?.[1];
    if (!password) throw new VerifyError(`No ${role} login in the server's seed.js.`);
    return { email, password };
}

const REDACT = new Set(["access", "password", "token"]);
function redact(value) {
    if (Array.isArray(value)) return value.map(redact);
    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, REDACT.has(k) ? "<redacted>" : redact(v)]),
        );
    }
    return value;
}

function apiBase() {
    const stack = readJson(stackFile);
    if (!stack?.ready) throw new VerifyError("The stack is not ready.", "Run `up` first.");
    return `http://localhost:${stack.apiPort}`;
}

// ---------- lifecycle: one owner, every failure path ----------

const ps = () =>
    execFileSync("ps", ["-eo", "pid=,pgid=,args="]).toString().split("\n").filter(Boolean);

function isStackGroup(pgid) {
    try {
        const args = execFileSync("ps", ["-o", "args=", "-p", String(pgid)]).toString();
        return args.includes("verify/stack.mjs");
    } catch {
        return false;
    }
}

function killGroup(pgid) {
    if (!pgid) return;
    try {
        process.kill(-pgid, "SIGTERM");
    } catch {
        return;
    }
    const end = Date.now() + 3000;
    while (Date.now() < end) {
        try {
            process.kill(-pgid, 0);
        } catch {
            return;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
    try {
        process.kill(-pgid, "SIGKILL");
    } catch {
        // gone
    }
}

// Stops everything this checkout's `up` may have started: the stack group (recorded the moment
// it was spawned), any Chrome using this checkout's profile folder (its pid is not recorded until
// the core saves state), and the groups in state.json. Sync, because it runs in an exit hook.
function cleanupAll() {
    const pgid = Number(existsSync(pgidFile) ? readFileSync(pgidFile, "utf8") : 0);
    if (pgid && isStackGroup(pgid)) killGroup(pgid);
    rmSync(pgidFile, { force: true });
    try {
        for (const line of ps()) {
            if (!line.includes(`--user-data-dir=${profileDir}`)) continue;
            killGroup(Number(line.trim().split(/\s+/)[1]));
        }
    } catch {
        // ps unavailable: state.json below still covers a recorded Chrome
    }
    const state = readJson(join(dir, "state.json"));
    for (const proc of Object.values(state?.processes ?? {})) killGroup(proc.pid);
    rmSync(join(dir, "state.json"), { force: true });
    rmSync(profileDir, { recursive: true, force: true });
}

function guardUp() {
    process.on("exit", (code) => {
        if (code !== 0) cleanupAll();
    });
    for (const [signal, code] of [
        ["SIGINT", 130],
        ["SIGTERM", 143],
    ]) {
        process.on(signal, () => {
            cleanupAll();
            process.exit(code);
        });
    }
}

// A group left by a `up` that was SIGKILLed: stop it by its recorded pgid (and only if it still is
// a stack.mjs group), so a new `up` never fights it for :5173.
function stopStale() {
    if (!existsSync(pgidFile)) return;
    const pgid = Number(readFileSync(pgidFile, "utf8"));
    if (pgid && isAlive(pgid) && isStackGroup(pgid)) killGroup(pgid);
    rmSync(pgidFile, { force: true });
}

// ---------- verify layer ----------

async function settle(page) {
    await page.until(`!document.querySelector("[aria-busy=true]")`, "loading to finish", 15000);
    await page.run(`document.fonts.ready.then(() => true)`);
    await sleep(300);
}

async function go(page, path) {
    await page.navigate(new URL(path, BASE).href);
    await settle(page);
    return {
        path: await page.run("location.pathname + location.search"),
        h1: await page.run(`document.querySelector("h1")?.innerText ?? null`),
    };
}

// A second DevTools connection that records the status of the page's network responses.
// (The core client drops events, so the flow listens on its own.)
async function watchNetwork(state) {
    const list = await (await fetch(`http://127.0.0.1:${state.chrome.port}/json/list`)).json();
    const target = list.find((t) => t.type === "page");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((done, fail) => {
        ws.onopen = done;
        ws.onerror = () => fail(new VerifyError("Network connection failed."));
    });
    const responses = [];
    let nextId = 0;
    const pending = new Map();
    ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && pending.has(msg.id)) pending.get(msg.id)();
        if (msg.method === "Network.responseReceived") {
            responses.push({
                url: msg.params.response.url,
                status: msg.params.response.status,
                type: msg.params.type,
            });
        }
    };
    const send = (method, params = {}) =>
        new Promise((done) => {
            const id = ++nextId;
            pending.set(id, done);
            ws.send(JSON.stringify({ id, method, params }));
        });
    await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    return { responses, close: () => ws.close() };
}

const flows = {
    smoke: {
        about: "Home page against the local server: GET /products/active is 200 in the browser, the list shows the API's names, layout fits.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const check = (name, ok, detail) => checks.push({ check: name, ok, detail });
            const base = apiBase();
            const net = await watchNetwork(state);
            try {
                await page.navigate(BASE);
                await page.waitFor("main [aria-busy=false]", 15000);
                await settle(page);

                const call = net.responses.find((r) => r.url === `${base}/products/active`);
                check(
                    "browser GET /products/active is 200",
                    call?.status === 200,
                    `status ${call?.status ?? "no call seen"}`,
                );

                const api = await (await fetch(`${base}/products/active`)).json();
                const shown = await page.run(
                    `[...document.querySelectorAll("main li")].map((li) => li.textContent.trim())`,
                );
                const names = api.map((p) => p.name);
                check(
                    "list shows the API's names",
                    names.length >= 2 && JSON.stringify(shown) === JSON.stringify(names),
                    JSON.stringify(shown),
                );

                const h1 = await page.run(`document.querySelector("main h1")?.textContent ?? ""`);
                check("hero line is the approved copy", h1.trim() === HERO, h1.trim());
                const footer = await page.run(
                    `document.querySelector("footer")?.textContent ?? ""`,
                );
                check("footer carries the tagline", footer.trim() === FOOTER, footer.trim());
                check(
                    "page origin is http://localhost:5173",
                    (await page.run("location.origin")) === "http://localhost:5173",
                    await page.run("location.origin"),
                );
                const overflow = await page.run(
                    `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
                );
                check("no horizontal scroll", overflow <= 0, `overflow ${overflow}px`);
                check(
                    "no console errors",
                    page.consoleErrors.length === 0,
                    page.consoleErrors.slice(0, 3).join(" | ") || "none",
                );
                const file = await shot(`smoke-${width}`);
                return { width, ok: checks.every((c) => c.ok), checks, screenshot: file };
            } finally {
                net.close();
            }
        },
    },
    notfound: {
        about: "Unknown path: the 404 page renders inside the layout (h1 404 in main, nav, footer) and the page does not scroll sideways.",
        async run(page, { width, shot }) {
            const checks = [];
            const check = (name, ok, detail) => checks.push({ check: name, ok, detail });
            await page.navigate(new URL("/nope", BASE).href);
            await page.waitFor("main h1", 15000);
            await settle(page);
            check(
                "path stays /nope",
                (await page.run("location.pathname")) === "/nope",
                await page.run("location.pathname"),
            );
            const h1 = await page.run(`document.querySelector("main h1")?.textContent ?? ""`);
            check("h1 404 is inside main", h1.trim() === "404", h1.trim());
            check(
                "nav is present",
                await page.run(`!!document.querySelector("nav.cm-nav")`),
                "nav.cm-nav",
            );
            const footer = await page.run(`document.querySelector("footer")?.textContent ?? ""`);
            check("footer carries the tagline", footer.trim() === FOOTER, footer.trim());
            const left = await page.run(
                `Math.round(document.querySelector("main h1").getBoundingClientRect().left)`,
            );
            check("content is not flush with the left edge", left > 0, `h1 left ${left}px`);
            const overflow = await page.run(
                `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
            );
            check("no horizontal scroll", overflow <= 0, `overflow ${overflow}px`);
            check(
                "no console errors",
                page.consoleErrors.length === 0,
                page.consoleErrors.slice(0, 3).join(" | ") || "none",
            );
            const file = await shot(`notfound-${width}`);
            return { width, ok: checks.every((c) => c.ok), checks, screenshot: file };
        },
    },
    register: {
        about: "Register page against the local server: five labelled fields, blocked 10-char mobile and 7-char password (no request sent), bad email -> 400 shown from the server, new random user -> 201 -> /login, then that login works; layout checks; light and dark.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const checkAll = (name, ok, detail) => checks.push({ check: name, ok, detail });
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (selector) => JSON.stringify(selector);
            const fill = (name, value) =>
                page.run(`(() => {
                    const el = document.querySelector("#register-${name}");
                    el.value = ${JSON.stringify(value)};
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                })()`);
            const text = (selector) =>
                page.run(`document.querySelector(${q(selector)})?.textContent.trim() ?? null`);
            const sent = () => net.responses.filter((r) => r.url === `${base}/users/register`);
            const submit = async () => {
                await page.run(`document.querySelector("main form button[type=submit]").click()`);
                await sleep(400);
            };
            // Same random, never printed: 11-digit mobile, 12-char password.
            const user = () => {
                const id = randomBytes(6).toString("hex");
                return {
                    firstName: "Pika",
                    lastName: "Verify",
                    email: `pika-${id}@example.com`,
                    mobileNo: `09${String(parseInt(id.slice(0, 8), 16))
                        .padStart(9, "0")
                        .slice(-9)}`,
                    password: randomBytes(6).toString("hex"),
                };
            };
            const fillAll = async (u) => {
                for (const [name, value] of Object.entries(u)) await fill(name, value);
            };
            const openRegister = async () => {
                await page.navigate(at("/register"));
                await page.waitFor("main form", 15000);
                await settle(page);
            };

            try {
                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const suffix = theme === "dark" ? "-dark" : "";

                    await page.navigate(BASE);
                    await page.run(
                        `localStorage.clear(); localStorage.setItem("theme", "${theme}")`,
                    );
                    await openRegister();
                    check(
                        "data-theme is set",
                        (await page.run(`document.documentElement.dataset.theme`)) === theme,
                        await page.run(`document.documentElement.dataset.theme`),
                    );
                    const body = await page.run(`getComputedStyle(document.body).backgroundColor`);
                    check(
                        "body colour is the theme's neutral",
                        body === (theme === "dark" ? "rgb(37, 91, 53)" : "rgb(243, 239, 228)"),
                        body,
                    );

                    // AC1: five fields with labels, read from the DOM.
                    const form = await page.run(`(() => {
                        const inputs = [...document.querySelectorAll("main form input")];
                        return {
                            labels: inputs.map(
                                (i) => document.querySelector('label[for="' + i.id + '"]')?.textContent.trim() ?? null,
                            ),
                            types: inputs.map((i) => i.type),
                            h1: document.querySelector("main h1")?.textContent.trim(),
                            lead: document.querySelector(".cm-auth-lead")?.textContent.trim(),
                            button: document.querySelector("main form button[type=submit]")?.textContent.trim(),
                            navLinks: [...document.querySelectorAll(".cm-nav .nav-link")].map((a) => a.textContent.trim()),
                        };
                    })()`);
                    check(
                        "five inputs with the right labels",
                        JSON.stringify(form.labels) ===
                            JSON.stringify([
                                "First name",
                                "Last name",
                                "Email",
                                "Mobile number",
                                "Password",
                            ]),
                        JSON.stringify(form.labels),
                    );
                    check(
                        "input types",
                        JSON.stringify(form.types) ===
                            JSON.stringify(["text", "text", "email", "tel", "password"]),
                        JSON.stringify(form.types),
                    );
                    check("h1 is Register", form.h1 === "Register", form.h1);
                    check(
                        "lead is the approved line",
                        form.lead === "Create an account.",
                        form.lead,
                    );
                    check(
                        "button reads Create account",
                        form.button === "Create account",
                        form.button,
                    );
                    check(
                        "nav has Log in and Register links",
                        form.navLinks.includes("Log in") && form.navLinks.includes("Register"),
                        JSON.stringify(form.navLinks),
                    );

                    // AC6: layout facts.
                    const m = await page.run(`(() => {
                        const r = (s) => {
                            const e = document.querySelector(s);
                            if (!e) return null;
                            const b = e.getBoundingClientRect();
                            return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), width: Math.round(b.width), height: Math.round(b.height) };
                        };
                        const inputs = [...document.querySelectorAll("main form input")].map((i) => i.getBoundingClientRect());
                        const toggle = document.querySelector(".cm-theme-toggle").getBoundingClientRect();
                        return {
                            art: r(".cm-auth-art"),
                            artImg: r(".cm-auth-art img"),
                            artLoaded: document.querySelector(".cm-auth-art img").naturalWidth > 0,
                            form: r(".cm-auth-form"),
                            h1: r("main h1"),
                            first: r("#register-firstName"),
                            last: r("#register-lastName"),
                            email: r("#register-email"),
                            button: r("main form button[type=submit]"),
                            minInput: Math.min(...inputs.map((b) => b.height)),
                            h1Align: getComputedStyle(document.querySelector("main h1")).textAlign,
                            leadAlign: getComputedStyle(document.querySelector(".cm-auth-lead")).textAlign,
                            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                        };
                    })()`);
                    check("art image loaded", m.artLoaded, `${m.artImg.width}x${m.artImg.height}`);
                    check("no horizontal scroll", m.overflow <= 0, `overflow ${m.overflow}px`);
                    check("inputs are at least 44px high", m.minInput >= 44, `${m.minInput}px`);
                    check(
                        "button is at least 44px high",
                        m.button.height >= 44,
                        `${m.button.height}px`,
                    );
                    check(
                        "h1 and lead are centred",
                        m.h1Align === "center" && m.leadAlign === "center",
                        `${m.h1Align}, ${m.leadAlign}`,
                    );
                    if (width >= 992) {
                        check(
                            "two columns: art left of the form, side by side",
                            m.art.right <= m.form.left &&
                                Math.abs(m.art.top - m.h1.top) < m.art.height,
                            `art ${m.art.left}-${m.art.right}, form ${m.form.left}-${m.form.right}`,
                        );
                        check(
                            "form column is 480px wide",
                            Math.abs(m.form.width - 480) <= 1,
                            `${m.form.width}px`,
                        );
                        check(
                            "art panel is at most 640px and square",
                            m.art.width <= 640 && Math.abs(m.art.width - m.art.height) <= 1,
                            `${m.art.width}x${m.art.height}`,
                        );
                        check(
                            "first and last name share a row",
                            m.first.top === m.last.top && m.first.right < m.last.left,
                            `${m.first.top}/${m.last.top}`,
                        );
                    } else {
                        check(
                            "stacked: art banner is 180px high above the heading",
                            m.art.height === 180 && m.art.bottom <= m.h1.top,
                            `art ${m.art.height}px, bottom ${m.art.bottom}, h1 top ${m.h1.top}`,
                        );
                        check(
                            "first and last name are stacked",
                            m.last.top >= m.first.bottom,
                            `${m.first.bottom} / ${m.last.top}`,
                        );
                    }
                    screenshots.push(
                        await shot(`register-empty-${width}${suffix}`, { full: true }),
                    );

                    // AC2 + AC3: blocked submits send nothing. Mobile 10 chars, then 12, then password 7.
                    const before = sent().length;
                    const good = user();
                    await fillAll({ ...good, mobileNo: "0917123456" });
                    await submit();
                    check(
                        "10-char mobile shows the message",
                        (await text("#register-mobileNo-error")) ===
                            "Enter an 11-digit mobile number.",
                        await text("#register-mobileNo-error"),
                    );
                    await fill("mobileNo", "091712345678");
                    await submit();
                    check(
                        "12-char mobile shows the message",
                        (await text("#register-mobileNo-error")) ===
                            "Enter an 11-digit mobile number.",
                        await text("#register-mobileNo-error"),
                    );
                    await fillAll({ ...good, password: "abcdefg" });
                    await submit();
                    check(
                        "7-char password shows the message",
                        (await text("#register-password-error")) ===
                            "Password must be at least 8 characters.",
                        await text("#register-password-error"),
                    );
                    check(
                        "no request to /users/register left the browser",
                        sent().length === before,
                        `${sent().length - before} responses`,
                    );

                    // Errors state: both field errors at once, wired with aria.
                    await fillAll({ ...good, mobileNo: "0917 123", password: "short" });
                    await submit();
                    const aria = await page.run(`(() => {
                        const input = document.querySelector("#register-mobileNo");
                        const msg = document.getElementById(input.getAttribute("aria-describedby"));
                        return {
                            invalid: input.getAttribute("aria-invalid"),
                            described: msg?.textContent.trim() ?? null,
                            border: getComputedStyle(input).borderTopColor,
                            icon: !!msg?.querySelector(".bi-exclamation-circle"),
                            errors: document.querySelectorAll(".cm-field-error").length,
                        };
                    })()`);
                    check(
                        "errors: aria-invalid + aria-describedby + icon + red border",
                        aria.invalid === "true" &&
                            aria.described === "Enter an 11-digit mobile number." &&
                            aria.icon &&
                            aria.border ===
                                (theme === "dark" ? "rgb(255, 220, 211)" : "rgb(168, 50, 30)"),
                        JSON.stringify(aria),
                    );
                    check("errors: exactly two field errors", aria.errors === 2, `${aria.errors}`);
                    screenshots.push(
                        await shot(`register-errors-${width}${suffix}`, { full: true }),
                    );

                    // AC4: server error on the page. Valid fields, email without "@".
                    await fillAll({ ...good, email: "not-an-email" });
                    const mark = sent().length;
                    await submit();
                    await page.until(
                        `document.querySelector("[role=alert]")`,
                        "server error banner",
                        8000,
                    );
                    const banner = await text("[role=alert]");
                    const bad = sent().slice(mark);
                    check(
                        "browser saw a 400 from /users/register",
                        bad.length >= 1 && bad.some((r) => r.status === 400),
                        JSON.stringify(bad.map((r) => `${r.type} ${r.status}`)),
                    );
                    const direct = await fetch(`${base}/users/register`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ ...good, email: "not-an-email" }),
                    });
                    const directBody = await direct.json();
                    check(
                        "banner shows the server's message, same as a direct call",
                        direct.status === 400 &&
                            banner === "Invalid email format" &&
                            banner === directBody.message,
                        `banner "${banner}", direct ${direct.status} "${directBody.message}"`,
                    );
                    check(
                        "still on /register, button enabled",
                        (await page.run(`location.pathname`)) === "/register" &&
                            (await page.run(
                                `!document.querySelector("main form button[type=submit]").disabled`,
                            )),
                    );

                    // AC5: happy path. 201 in the browser, then the Log in page.
                    await fillAll(good);
                    const mark2 = sent().length;
                    await submit();
                    await page.until(`location.pathname === "/login"`, "the Log in page", 10000);
                    await settle(page);
                    const created = sent().slice(mark2);
                    check(
                        "browser saw 201 from /users/register",
                        created.some((r) => r.status === 201),
                        JSON.stringify(created.map((r) => `${r.type} ${r.status}`)),
                    );
                    const after = await page.run(`({
                        path: location.pathname + location.search,
                        h1: document.querySelector("main h1")?.textContent.trim(),
                        state: document.querySelector("[data-state]")?.dataset.state ?? null,
                        token: localStorage.getItem("token"),
                        hash: /\\$2[aby]\\$/.test(document.documentElement.innerHTML),
                    })`);
                    check(
                        "location is /login?registered=1",
                        after.path === "/login?registered=1",
                        after.path,
                    );
                    check("h1 is Log in", after.h1 === "Log in", after.h1);
                    check(
                        "data-state is registered",
                        after.state === "registered",
                        String(after.state),
                    );
                    check(
                        "no token stored, no password hash on the page",
                        after.token === null && !after.hash,
                    );
                    screenshots.push(
                        await shot(`register-after-${width}${suffix}`, { full: true }),
                    );

                    // The account exists on the server (status only; nothing secret is printed).
                    const login = await fetch(`${base}/users/login`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ email: good.email, password: good.password }),
                    });
                    const loginBody = await login.json().catch(() => ({}));
                    check(
                        "POST /users/login with the new user is 200 and returns an access token",
                        login.status === 200 && typeof loginBody.access === "string",
                        `status ${login.status}`,
                    );
                }
                checkAll(
                    "no console errors",
                    page.consoleErrors.length === 0,
                    page.consoleErrors.slice(0, 3).join(" | ") || "none",
                );
                return { width, ok: checks.every((c) => c.ok), checks, screenshots };
            } finally {
                net.close();
                await page.run(`localStorage.clear()`).catch(() => {});
            }
        },
    },
    theme: {
        about: "Theme switch: toggle on / and /nope (far right, 44x44, labelled), click flips and survives reload, device default both ways, no wrong theme while loading, dark colour values.",
        async run(page, { width, shot }) {
            const checks = [];
            const check = (name, ok, detail) => checks.push({ check: name, ok, detail });
            const at = (path) => new URL(path, BASE).href;
            const theme = () => page.run(`document.documentElement.getAttribute("data-theme")`);
            const saved = () => page.run(`localStorage.getItem("theme")`);
            const label = () =>
                page.run(`document.querySelector(".cm-theme-toggle")?.getAttribute("aria-label")`);
            const css = (selector, prop) =>
                page.run(
                    `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).${prop}`,
                );
            const open = async (path) => {
                await page.navigate(at(path));
                await page.waitFor(".cm-theme-toggle", 15000);
                await settle(page);
            };
            const device = (value) =>
                page.send("Emulation.setEmulatedMedia", {
                    features: value ? [{ name: "prefers-color-scheme", value }] : [],
                });
            const rgb = (hex) =>
                `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

            try {
                // Light device, nothing saved: the starting point.
                await device("light");
                await page.navigate(BASE);
                await page.run(`localStorage.clear()`);

                // Toggle placement, size and label on two routes (AC1, AC2).
                for (const path of ["/", "/nope"]) {
                    await open(path);
                    const box = await page.run(`(() => {
                        const t = document.querySelector(".cm-theme-toggle").getBoundingClientRect();
                        const others = [...document.querySelectorAll(".cm-nav a, .cm-nav button")]
                            .filter((el) => !el.classList.contains("cm-theme-toggle"))
                            .map((el) => el.getBoundingClientRect())
                            .filter((r) => r.width > 0 && r.height > 0);
                        return {
                            count: document.querySelectorAll(".cm-theme-toggle").length,
                            width: t.width,
                            height: t.height,
                            right: Math.round(t.right),
                            otherRight: Math.round(Math.max(0, ...others.map((r) => r.right))),
                            viewport: document.documentElement.clientWidth,
                        };
                    })()`);
                    check(`${path}: one toggle`, box.count === 1, `${box.count}`);
                    check(
                        `${path}: toggle is the rightmost nav item`,
                        box.right >= box.otherRight,
                        `toggle right ${box.right}, others ${box.otherRight}, viewport ${box.viewport}`,
                    );
                    check(
                        `${path}: hit area is at least 44x44`,
                        box.width >= 44 && box.height >= 44,
                        `${box.width}x${box.height}`,
                    );
                    check(
                        `${path}: aria-label names the action`,
                        (await label()) === "Switch to dark theme",
                        await label(),
                    );
                }

                // Click flips, saves, and survives a reload (AC3).
                await open("/");
                check("light: data-theme is light", (await theme()) === "light", await theme());
                check("light: nothing saved before a click", (await saved()) === null);
                const lightShot = await shot(`theme-light-${width}`);
                await page.run(`document.querySelector(".cm-theme-toggle").click()`);
                check("click: data-theme is dark", (await theme()) === "dark", await theme());
                check(
                    "click: localStorage.theme is dark",
                    (await saved()) === "dark",
                    await saved(),
                );
                check(
                    "click: label offers the light theme",
                    (await label()) === "Switch to light theme",
                    await label(),
                );
                check(
                    "click: icon is the sun",
                    await page.run(`!!document.querySelector(".cm-theme-toggle .bi-sun")`),
                );
                await open("/nope");
                check("reload on /nope keeps dark", (await theme()) === "dark", await theme());
                await open("/");
                check("reload on / keeps dark", (await theme()) === "dark", await theme());

                // Dark colours (AC7).
                const dark = {
                    body: await css("body", "backgroundColor"),
                    nav: await css("nav.cm-nav", "backgroundColor"),
                    hero: await css(".hero-band", "backgroundColor"),
                    heroText: await css(".hero-band h1", "color"),
                    footer: await css("footer.cm-footer", "backgroundColor"),
                };
                check("dark: body is #255b35", dark.body === rgb("#255b35"), dark.body);
                check("dark: nav is #255b35", dark.nav === rgb("#255b35"), dark.nav);
                check("dark: hero panel is #e289b3", dark.hero === rgb("#e289b3"), dark.hero);
                check(
                    "dark: hero text is #1e3522",
                    dark.heroText === rgb("#1e3522"),
                    dark.heroText,
                );
                check("dark: footer is #1c472a", dark.footer === rgb("#1c472a"), dark.footer);
                const toggleColor = await css(".cm-theme-toggle", "color");
                const navLinkColor = await css(".cm-nav .nav-link", "color");
                check(
                    "dark: toggle colour is #f3efe4 and equals the nav link colour",
                    toggleColor === rgb("#f3efe4") && toggleColor === navLinkColor,
                    `${toggleColor} vs ${navLinkColor}`,
                );
                const darkShot = await shot(`theme-dark-${width}`);

                await page.run(`document.querySelector(".cm-theme-toggle").click()`);
                check(
                    "click back: light and saved",
                    (await theme()) === "light" && (await saved()) === "light",
                );
                await open("/");
                check(
                    "reload after click back is light",
                    (await theme()) === "light",
                    await theme(),
                );
                const light = await css("body", "backgroundColor");
                check("light: body is #f3efe4", light === rgb("#f3efe4"), light);

                // No saved choice: the device decides (AC4).
                for (const mode of ["dark", "light"]) {
                    await page.run(`localStorage.clear()`);
                    await device(mode);
                    await open("/");
                    check(
                        `no saved choice, ${mode} device: data-theme is ${mode}`,
                        (await theme()) === mode,
                        await theme(),
                    );
                    const body = await css("body", "backgroundColor");
                    const want = mode === "dark" ? "#255b35" : "#f3efe4";
                    check(
                        `no saved choice, ${mode} device: body is ${want}`,
                        body === rgb(want),
                        body,
                    );
                }

                // No wrong theme while loading (AC5): record every data-theme value and the value at
                // first paint from the first moment of a new document.
                const probe = `(() => {
                    const seen = [];
                    const p = (window.__themeProbe = { seen, paint: [] });
                    new MutationObserver((records) => {
                        for (const r of records) {
                            seen.push({
                                from: r.oldValue,
                                to: r.target.getAttribute("data-theme"),
                                bodyParsed: !!document.body,
                            });
                        }
                    }).observe(document, {
                        attributes: true,
                        attributeFilter: ["data-theme"],
                        attributeOldValue: true,
                        subtree: true,
                    });
                    new PerformanceObserver((list) => {
                        for (const e of list.getEntries()) {
                            p.paint.push({
                                name: e.name,
                                theme: document.documentElement.getAttribute("data-theme"),
                            });
                        }
                    }).observe({ type: "paint", buffered: true });
                })()`;
                const { identifier } = await page.send("Page.addScriptToEvaluateOnNewDocument", {
                    source: probe,
                });
                try {
                    for (const [savedValue, deviceValue] of [
                        ["dark", "light"],
                        ["light", "dark"],
                    ]) {
                        await device(deviceValue);
                        await page.run(
                            `localStorage.setItem("theme", ${JSON.stringify(savedValue)})`,
                        );
                        await open("/");
                        await sleep(300);
                        const seen = await page.run(`window.__themeProbe`);
                        const values = seen.seen.map(
                            (s) => `${s.from}->${s.to}${s.bodyParsed ? " (body parsed)" : ""}`,
                        );
                        check(
                            `loading, saved ${savedValue} on a ${deviceValue} device: data-theme is set while <head> is still parsing (no <body> yet) and only ever holds the saved value`,
                            seen.seen.length > 0 &&
                                seen.seen[0].from === null &&
                                seen.seen[0].bodyParsed === false &&
                                seen.seen.every((s) => s.to === savedValue),
                            values.join(", ") || "never set",
                        );
                        check(
                            `loading, saved ${savedValue} on a ${deviceValue} device: right theme at first paint`,
                            seen.paint.length > 0 &&
                                seen.paint.every((e) => e.theme === savedValue),
                            JSON.stringify(seen.paint),
                        );
                    }
                } finally {
                    await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
                }

                check(
                    "no console errors",
                    page.consoleErrors.length === 0,
                    page.consoleErrors.slice(0, 3).join(" | ") || "none",
                );
                return {
                    width,
                    ok: checks.every((c) => c.ok),
                    checks,
                    screenshots: [lightShot, darkShot],
                };
            } finally {
                await page.run(`localStorage.clear()`).catch(() => {});
                await device(null).catch(() => {});
            }
        },
    },
};

async function runFlow(args, { withPage, rel }) {
    if (args.list) {
        return {
            ok: true,
            flows: Object.entries(flows).map(([name, f]) => ({ name, about: f.about })),
        };
    }
    const name = args._[0];
    const flow = flows[name];
    if (!flow) throw new VerifyError(`Unknown flow "${name}".`, "Run `flow --list`.");
    return withPage(async (page, state) => {
        const steps = [];
        for (const width of widths(args.width, "390,1440")) {
            await page.setWidth(width);
            // Returns the last file written: the full-page one when `full` is set.
            const shot = async (label, options) => {
                const files = await page.screenshot(
                    join(root, state.evidence, `${label}.png`),
                    options,
                );
                return rel(files.at(-1));
            };
            steps.push(await flow.run(page, { width, state, shot }));
        }
        return { ok: steps.every((s) => s.ok), flow: name, steps };
    });
}

// Wide screens: nav, main and footer each hold their content in a .container-max of exactly
// min(viewport, 1920)px, centred; nav and footer backgrounds span the viewport; main content stays
// inside its container; the page does not scroll sideways.
async function fit(args, { withPage }) {
    if (args._[0] !== "wide") throw new VerifyError("Usage: fit wide [--width 1920,2560].");
    return withPage(async (page) => {
        await page.navigate(BASE);
        await page.waitFor("main [aria-busy=false]", 15000);
        const results = [];
        for (const width of widths(args.width, "1920,2560")) {
            await page.setWidth(width, 1000);
            const m = await page.run(`(() => {
                const view = document.documentElement.clientWidth;
                const rect = (el) => {
                    const r = el.getBoundingClientRect();
                    return { left: Math.round(r.left), right: Math.round(view - r.right), width: Math.round(r.width) };
                };
                const pick = (selector) => {
                    const el = document.querySelector(selector);
                    return el ? rect(el) : null;
                };
                const main = document.querySelector("main");
                const mainBox = main.closest(".container-max").getBoundingClientRect();
                const mainRect = main.getBoundingClientRect();
                return {
                    view,
                    boxes: [...document.querySelectorAll(".container-max")].map(rect),
                    nav: pick("nav.cm-nav"),
                    footer: pick("footer.cm-footer"),
                    main: pick("main"),
                    mainInside: mainRect.left >= mainBox.left - 1 && mainRect.right <= mainBox.right + 1,
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                };
            })()`);
            const want = Math.min(width, 1920);
            const side = (width - want) / 2;
            const containerOk =
                m.boxes.length === 3 &&
                m.boxes.every(
                    (b) =>
                        Math.abs(b.width - want) <= 1 &&
                        Math.abs(b.left - side) <= 1 &&
                        Math.abs(b.right - side) <= 1,
                );
            const backgroundsOk = [m.nav, m.footer].every(
                (b) => b && b.left === 0 && b.right === 0 && b.width === m.view,
            );
            results.push({
                width,
                ok: containerOk && backgroundsOk && m.mainInside && m.overflow <= 0,
                expected: { containerWidth: want, side },
                containers: m.boxes,
                navBackground: m.nav,
                footerBackground: m.footer,
                main: m.main,
                mainInsideContainer: m.mainInside,
                overflow: m.overflow,
            });
        }
        return { ok: results.every((r) => r.ok), results };
    });
}

// api <METHOD> <path> [json] [--as admin|shopper] [--expect N]
async function apiCall(args) {
    const [method = "GET", path, body] = args._;
    if (!path)
        throw new VerifyError(
            "Usage: api <METHOD> <path> [json] [--as admin|shopper] [--expect N].",
        );
    const base = apiBase();
    const headers = { "Content-Type": "application/json" };
    if (args.as) {
        if (!["admin", "shopper"].includes(args.as))
            throw new VerifyError("--as is admin or shopper.");
        const login = await fetch(`${base}/users/login`, {
            method: "POST",
            headers,
            body: JSON.stringify(seedLogin(args.as)),
        });
        if (login.status !== 200)
            throw new VerifyError(`Login as ${args.as} answered ${login.status}.`);
        headers.Authorization = `Bearer ${(await login.json()).access}`;
    }
    const res = await fetch(`${base}${path}`, {
        method: method.toUpperCase(),
        headers,
        body: body ? body : undefined,
    });
    const text = await res.text();
    let data;
    try {
        data = redact(JSON.parse(text));
    } catch {
        data = text.slice(0, 500);
    }
    const expected = args.expect === undefined ? undefined : Number(args.expect);
    const ok = expected === undefined ? res.ok : res.status === expected;
    return {
        ok,
        method: method.toUpperCase(),
        path,
        as: args.as ?? null,
        status: res.status,
        ...(expected === undefined ? {} : { expected }),
        body: JSON.stringify(data).length > 1500 ? JSON.stringify(data).slice(0, 1500) + "…" : data,
    };
}

export default {
    name: "pika-cha",
    defaultWidths: "390,1440",
    settle,
    go,

    async startApp(instance, args) {
        if (!findChrome()) {
            throw new VerifyError(
                "No Chrome found.",
                "Set CHROME_BIN or install one under ~/.cache/ms-playwright.",
            );
        }
        const mongod = findMongod();
        if (!mongod) throw new VerifyError("No mongod found.", "Set MONGOD_BIN.");
        if (!existsSync(join(SERVER_DIR, "index.js"))) {
            throw new VerifyError(`No pika-cha-server at ${SERVER_DIR}.`, "Set PIKA_CHA_SERVER.");
        }
        if (!existsSync(join(SERVER_DIR, "node_modules"))) {
            throw new VerifyError(
                "The server has no node_modules.",
                `Run npm install in ${SERVER_DIR}.`,
            );
        }
        guardUp();
        stopStale();
        if ((await portOpen(5173, "127.0.0.1")) || (await portOpen(5173, "::1"))) {
            throw new VerifyError(
                "Port 5173 is in use.",
                "Stop your dev server, then run `up` again.",
            );
        }

        const revision = sourceRevision(root);
        let apiPort;
        if (args["no-build"]) {
            const built = readJson(buildFile);
            if (!built || built.revision !== revision || built.digest !== digestOf(OUT_DIR)) {
                throw new VerifyError(
                    "The saved build does not match the source or .verify/dist.",
                    "Run `up` without --no-build.",
                );
            }
            apiPort = built.apiPort;
            if (!(await portFree(apiPort))) {
                throw new VerifyError(
                    `API port ${apiPort} from the saved build is busy.`,
                    "Run `up` without --no-build.",
                );
            }
        } else {
            apiPort = await freePort();
            try {
                execFileSync(
                    "npm",
                    ["run", "build", "--", "--outDir", ".verify/dist", "--emptyOutDir"],
                    {
                        cwd: root,
                        stdio: "pipe",
                        env: { ...process.env, VITE_API_URL: `http://localhost:${apiPort}` },
                    },
                );
            } catch (err) {
                throw new VerifyError(
                    `build failed: ${String(err.stderr ?? err.message).slice(-600)}`,
                    "Fix the build, then `up` again.",
                );
            }
            writeFileSync(
                buildFile,
                JSON.stringify({ revision, apiPort, digest: digestOf(OUT_DIR) }, null, 2) + "\n",
            );
        }
        const mongoPort = await freePort();

        rmSync(stackFile, { force: true });
        const proc = instance.start("stack", process.execPath, [
            join(root, "scripts", "verify", "stack.mjs"),
            String(mongoPort),
            String(apiPort),
            SERVER_DIR,
            mongod,
            OUT_DIR,
        ]);
        writeFileSync(pgidFile, String(proc.pid));

        for (let i = 0; i < 300; i++) {
            const stack = readJson(stackFile);
            if (stack?.ready) return { ...proc, base: BASE, revision };
            if (stack?.error) {
                throw new VerifyError(
                    `stack failed: ${stack.error}`,
                    "Read the logs in .verify/logs/.",
                );
            }
            if (!isAlive(proc.pid)) {
                throw new VerifyError(
                    "The stack supervisor exited.",
                    "Read .verify/logs/stack.log.",
                );
            }
            await sleep(200);
        }
        throw new VerifyError(
            "The stack did not become ready in 60 s.",
            "Read the logs in .verify/logs/.",
        );
    },

    async doctor(page) {
        const stack = readJson(stackFile);
        const checks = [];
        const check = (name, ok, detail) =>
            checks.push({ check: name, ok, ...(detail ? { detail } : {}) });
        const log = (name) => {
            const file = join(dir, "logs", `${name}.log`);
            return existsSync(file) ? readFileSync(file, "utf8") : "";
        };

        check("stack ready", Boolean(stack?.ready), stack?.phase);
        check(
            "mongod port open",
            await portOpen(stack?.mongoPort, "127.0.0.1"),
            `port ${stack?.mongoPort}`,
        );
        const online = /API is now online on port \d+/.exec(log("api"))?.[0];
        check("api online log", Boolean(online), online);
        const seeded = [...log("seed").matchAll(/Seeded (\S+)/g)].map((m) => m[1]);
        check(
            "seed added admin and shopper",
            seeded.includes("admin@mail.com") && seeded.includes("jamesdoe@mail.com"),
            seeded.join(", "),
        );
        try {
            const res = await fetch(`http://localhost:${stack.apiPort}/products/active`);
            const list = await res.json();
            check(
                "GET /products/active is 200",
                res.status === 200 && Array.isArray(list),
                `status ${res.status}, ${list.length} products`,
            );
        } catch (err) {
            check("GET /products/active is 200", false, err.message);
        }
        check(
            "page origin is http://localhost:5173",
            (await page.run("location.origin")) === "http://localhost:5173",
            await page.run("location.origin"),
        );

        const built = readJson(buildFile);
        const digest = digestOf(OUT_DIR);
        check(
            "served build is the recorded build",
            Boolean(built) && built.digest === digest,
            `digest ${digest}`,
        );

        const git = (...a) => execFileSync("git", a, { cwd: SERVER_DIR }).toString().trim();
        let dirty = "unreadable";
        let head = "?";
        try {
            dirty = git("status", "--porcelain");
            head = git("rev-parse", "--short", "HEAD");
        } catch {
            // reported below
        }
        check("server checkout has no local changes", dirty === "", `HEAD ${head}`);
        check("no .env in the server checkout", !existsSync(join(SERVER_DIR, ".env")));
        check("no .env in this repo", !existsSync(join(root, ".env")));
        const tracked = execFileSync("git", ["ls-files"], { cwd: root }).toString().split("\n");
        check("no .env tracked in this repo", !tracked.some((f) => /(^|\/)\.env$/.test(f)));
        return { checks };
    },

    help: [
        "api <METHOD> <path> [json] [--as admin|shopper] [--expect N]   call the local server (tokens and hashes are redacted)",
        "flow --list | flow <name> [--width 390,1440]                   drive the app against the local server, with screenshots",
        "fit wide [--width 1920,2560]                                   nav, main, footer in 1920px centred containers, backgrounds full width, no sideways scroll",
    ],

    commands: { api: apiCall, flow: runFlow, fit },
};
