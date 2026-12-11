// verify project layer for pika-cha (client). Shared core: core.mjs / cli.mjs (verify-core v1).
//
// `up` runs the whole local stack, nothing shared and nothing deployed:
//   private mongod (.verify/mongo) -> seed -> pika-cha-server (read-only checkout, env vars only)
//   -> two fixture products through the API -> the client built against that API and served on
//   http://localhost:5173 (the only client origin the server's CORS allows besides :8000).
// stack.mjs supervises those four processes as ONE process group; this file owns that group
// until `up` has finished, and kills it on every failure path (error, signal, non-zero exit).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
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
            responses.push({ url: msg.params.response.url, status: msg.params.response.status });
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
            const shot = async (label) => {
                const [file] = await page.screenshot(join(root, state.evidence, `${label}.png`));
                return rel(file);
            };
            steps.push(await flow.run(page, { width, state, shot }));
        }
        return { ok: steps.every((s) => s.ok), flow: name, steps };
    });
}

// Wide screens: every .container-max is at most 1920px, centred, and the page does not scroll sideways.
async function fit(args, { withPage }) {
    if (args._[0] !== "wide") throw new VerifyError("Usage: fit wide [--width 1920,2560].");
    return withPage(async (page) => {
        await page.navigate(BASE);
        await page.waitFor("main [aria-busy=false]", 15000);
        const results = [];
        for (const width of widths(args.width, "1920,2560")) {
            await page.setWidth(width, 1000);
            const m = await page.run(`(() => {
                const boxes = [...document.querySelectorAll(".container-max")].map((el) => {
                    const r = el.getBoundingClientRect();
                    return { width: Math.round(r.width), left: Math.round(r.left), right: Math.round(innerWidth - r.right) };
                });
                return { boxes, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
            })()`);
            const containerOk =
                m.boxes.length >= 3 &&
                m.boxes.every((b) => b.width <= 1920 && Math.abs(b.left - b.right) <= 1);
            results.push({
                width,
                ok: containerOk && m.overflow <= 0,
                containers: m.boxes,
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
        "fit wide [--width 1920,2560]                                   containers stay within 1920px, centred, no sideways scroll",
    ],

    commands: { api: apiCall, flow: runFlow, fit },
};
