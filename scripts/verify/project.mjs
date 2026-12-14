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
    const requests = [];
    const wantBody = new Map();
    const urlOf = new Map();
    let nextId = 0;
    const pending = new Map();
    ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg.result);
        if (msg.method === "Network.requestWillBeSent") {
            requests.push({
                url: msg.params.request.url,
                method: msg.params.request.method,
                postData: msg.params.request.postData,
                type: msg.params.type,
            });
        }
        // A request the flow fails on purpose (CDP Fetch.failRequest) never gets a response. It is recorded
        // as one with status 0, so a flow that uses net.requests.length as a position in net.responses
        // (ECA-23 and later) stays aligned.
        if (
            msg.method === "Network.loadingFailed" &&
            !msg.params.canceled &&
            urlOf.has(msg.params.requestId)
        ) {
            const known = urlOf.get(msg.params.requestId);
            responses.push({ url: known.url, status: 0, type: msg.params.type ?? known.type });
        }
        if (msg.method === "Network.requestWillBeSent")
            urlOf.set(msg.params.requestId, { url: msg.params.request.url, type: msg.params.type });
        if (msg.method === "Network.responseReceived") {
            const entry = {
                url: msg.params.response.url,
                status: msg.params.response.status,
                type: msg.params.type,
            };
            responses.push(entry);
            // The body of a remove-from-cart answer is kept (entry.body) so a flow can read updatedCart.
            if (entry.type !== "Preflight" && entry.url.endsWith("/remove-from-cart")) {
                wantBody.set(msg.params.requestId, entry);
            }
        }
        if (msg.method === "Network.loadingFinished" && wantBody.has(msg.params.requestId)) {
            const entry = wantBody.get(msg.params.requestId);
            wantBody.delete(msg.params.requestId);
            send("Network.getResponseBody", { requestId: msg.params.requestId }).then((got) => {
                entry.body = got?.body ?? "";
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
    return { responses, requests, close: () => ws.close() };
}

// A second DevTools connection that can PAUSE the page's PATCH requests (CDP Fetch.enable), so a
// flow can look at the screen while a request is truly in flight. Preflights and everything else
// that matches the pattern are continued at once; only a request with `method` (PATCH, or PUT for
// clear-cart, POST for checkout) is held while hold() is on, or failed at the network level (CDP
// Fetch.failRequest, the server never sees it) while fail() is on.
async function pausePatches(state, urlPattern, method = "PATCH") {
    const list = await (await fetch(`http://127.0.0.1:${state.chrome.port}/json/list`)).json();
    const target = list.find((t) => t.type === "page");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((done, fail) => {
        ws.onopen = done;
        ws.onerror = () => fail(new VerifyError("Pause connection failed."));
    });
    let nextId = 0;
    let holding = false;
    let failing = false;
    const held = [];
    const send = (method, params = {}) => {
        ws.send(JSON.stringify({ id: ++nextId, method, params }));
    };
    ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.method !== "Fetch.requestPaused") return;
        const { requestId, request } = msg.params;
        if (failing && request.method === method) {
            send("Fetch.failRequest", { requestId, errorReason: "Failed" });
        } else if (holding && request.method === method) held.push(requestId);
        else send("Fetch.continueRequest", { requestId });
    };
    send("Fetch.enable", { patterns: [{ urlPattern, requestStage: "Request" }] });
    return {
        hold() {
            holding = true;
        },
        // Every matching request now fails with a network error until close().
        fail() {
            failing = true;
        },
        // Resolves once a request is paused (not just sent): that is the "request is running" state.
        async paused(ms = 10000) {
            const until = Date.now() + ms;
            while (Date.now() < until) {
                if (held.length) return held.length;
                await sleep(50);
            }
            throw new VerifyError(`No ${method} was paused.`);
        },
        release() {
            holding = false;
            for (const requestId of held.splice(0)) send("Fetch.continueRequest", { requestId });
        },
        close() {
            try {
                holding = false;
                failing = false;
                for (const requestId of held.splice(0)) {
                    send("Fetch.continueRequest", { requestId });
                }
                send("Fetch.disable");
                ws.close();
            } catch {
                // already closed
            }
        },
    };
}

const flows = {
    smoke: {
        about: "Home page against the local server: GET /products/active is 200 in the browser, the cards show the API's names, layout fits.",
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
                    `[...document.querySelectorAll("main .cm-product-grid .cm-product-name")].map((el) => el.textContent.trim())`,
                );
                const names = api.map((p) => p.name);
                check(
                    "cards show the API's names",
                    names.length >= 2 && JSON.stringify(shown) === JSON.stringify(names),
                    JSON.stringify(shown),
                );

                const h1 = await page.run(`document.querySelector("main h1")?.textContent ?? ""`);
                check("hero h1 is MATCHA", h1.trim() === "MATCHA", h1.trim());
                const tagline = await page.run(
                    `document.querySelector("main .cm-hero-tagline")?.textContent ?? ""`,
                );
                check("hero tagline is the approved copy", tagline.trim() === HERO, tagline.trim());
                const footer = await page.run(
                    `document.querySelector("footer")?.textContent ?? ""`,
                );
                check("footer carries the tagline", footer.includes(FOOTER), footer.trim());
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
    catalog: {
        about: "Catalog and Product page against the local server: admin API makes two products and one archived product; / lists exactly GET /products/active (archived name absent), name/description/price per card equal the API, 2-up at 390 and 4-up at 1440, tin images load, cards >= 44px, theme colours; card 2 opens /products/<_id> with the API's values; guest sees the account message and a Log in link, no Add to cart; bad and unknown ids show the server's text; a seeded shopper sees the stepper and ADD TO CART, not the Log in block; light and dark.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (value) => JSON.stringify(value);
            const MESSAGE = "You need an account to add to cart.";
            const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
            const rgb = (hex) =>
                `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
            const COLOURS = {
                light: { body: "#f3efe4", card: "#fbf9f4", well: "#f7d0e1" },
                dark: { body: "#255b35", card: "#326e43", well: "#85b837" },
            };
            const json = (res) => res.json();

            // Admin API: tokens stay in this process and are never printed.
            const login = await fetch(`${base}/users/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(seedLogin("admin")),
            });
            const adminHeaders = {
                "Content-Type": "application/json",
                Authorization: `Bearer ${(await login.json()).access}`,
            };
            const adminCall = (method, path, body) =>
                fetch(`${base}${path}`, {
                    method,
                    headers: adminHeaders,
                    body: body ? JSON.stringify(body) : undefined,
                });
            const mark = randomBytes(3).toString("hex");
            const made = [];
            const make = async (letter, price) => {
                const res = await adminCall("POST", "/products", {
                    name: `Verify Tin ${letter} ${mark}`,
                    description: `Verify description ${letter} ${mark}`,
                    price,
                });
                const body = await res.json();
                made.push(body);
                return { status: res.status, product: body };
            };

            const text = (selector) =>
                page.run(`document.querySelector(${q(selector)})?.textContent.trim() ?? null`);
            const open = async (path, ready) => {
                await page.navigate(at(path));
                await page.waitFor(ready, 15000);
                await settle(page);
            };

            try {
                const a = await make("A", 1234.5);
                const b = await make("B", 38);
                const c = await make("C", 99);
                const archived = await adminCall("PATCH", `/products/${c.product._id}/archive`);
                checks.push({
                    check: "admin API: two products created (201), a third created and archived (200)",
                    ok:
                        a.status === 201 &&
                        b.status === 201 &&
                        c.status === 201 &&
                        archived.status === 200,
                    detail: `create ${a.status}/${b.status}/${c.status}, archive ${archived.status}`,
                });

                const bad = await fetch(`${base}/products/nope`);
                const none = await fetch(`${base}/products/000000000000000000000000`);
                const stillThere = await fetch(`${base}/products/${c.product._id}`);
                checks.push({
                    check: "API: 400 Invalid product ID, 404 Product not found, archived id still 200 with isActive false",
                    ok:
                        bad.status === 400 &&
                        (await json(bad)).error === "Invalid product ID" &&
                        none.status === 404 &&
                        (await json(none)).error === "Product not found" &&
                        stillThere.status === 200 &&
                        (await json(stillThere)).isActive === false,
                    detail: `${bad.status} / ${none.status} / ${stillThere.status}`,
                });

                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const want = COLOURS[theme];

                    await page.navigate(BASE);
                    await page.run(
                        `localStorage.clear(); localStorage.setItem("theme", "${theme}")`,
                    );
                    const errorsBefore = page.consoleErrors.length;
                    const seen = net.responses.length;
                    await open("/", ".cm-product-card");

                    // AC1: exactly the API's active set.
                    const list = await json(await fetch(`${base}/products/active`));
                    const call = net.responses
                        .slice(seen)
                        .find((r) => r.url === `${base}/products/active`);
                    check(
                        "browser GET /products/active is 200",
                        call?.status === 200,
                        `status ${call?.status ?? "no call seen"}`,
                    );
                    const cards =
                        await page.run(`[...document.querySelectorAll(".cm-product-grid .cm-product-card")].map((card) => {
                        const shown = [...card.querySelectorAll("img")].filter((i) => getComputedStyle(i).display !== "none");
                        const img = shown.length === 1 ? shown[0] : null;
                        const rect = card.getBoundingClientRect();
                        return {
                            href: card.getAttribute("href"),
                            name: card.querySelector(".cm-product-name")?.textContent.trim(),
                            description: card.querySelector(".cm-product-description")?.textContent.trim(),
                            price: card.querySelector(".cm-product-price")?.textContent.trim(),
                            tin: img ? { loaded: img.complete && img.naturalWidth > 0, src: img.currentSrc.split("/").pop() } : null,
                            height: Math.round(rect.height),
                            width: Math.round(rect.width),
                            left: Math.round(rect.left),
                            top: Math.round(rect.top),
                            card: getComputedStyle(card).backgroundColor,
                            well: getComputedStyle(card.querySelector(".cm-product-well")).backgroundColor,
                        };
                    })`);
                    check(
                        "cards are exactly the API's active products (same set, same order, same count)",
                        JSON.stringify(cards.map((x) => x.name)) ===
                            JSON.stringify(list.map((p) => p.name)) && cards.length >= 3,
                        `${cards.length} cards, API ${list.length}`,
                    );
                    check(
                        "the two new active products show, the archived one does not",
                        cards.some((x) => x.name === a.product.name) &&
                            cards.some((x) => x.name === b.product.name) &&
                            !cards.some((x) => x.name === c.product.name) &&
                            !(await page.run(`document.body.textContent`)).includes(c.product.name),
                        `archived name present on page: ${(await page.run(`document.body.textContent`)).includes(c.product.name)}`,
                    );

                    // AC2: name, description, price per card, from the API.
                    const mismatches = cards.flatMap((x, i) => {
                        const p = list[i];
                        const same =
                            x.name === p.name &&
                            x.description === p.description &&
                            x.price === usd.format(p.price) &&
                            x.href === `/products/${p._id}`;
                        return same ? [] : [`${i}: ${JSON.stringify(x)}`];
                    });
                    check(
                        "every card's name, description, price (USD) and link equal the API",
                        mismatches.length === 0,
                        mismatches[0] ??
                            `${cards.length} cards match; ${a.product.name} ${usd.format(1234.5)}`,
                    );

                    // AC5/AC6: layout and tokens.
                    const cols = await page.run(
                        `getComputedStyle(document.querySelector(".cm-product-grid")).gridTemplateColumns.split(" ").length`,
                    );
                    const firstRow = cards.filter((x) => x.top === cards[0].top).length;
                    check(
                        `${width >= 992 ? 4 : 2} columns at ${width}`,
                        cols === (width >= 992 ? 4 : 2) &&
                            firstRow === Math.min(cols, cards.length),
                        `grid ${cols} columns, ${firstRow} cards in the first row`,
                    );
                    check(
                        "exactly one tin image is visible in every card, and it is loaded",
                        cards.every((x) => x.tin?.loaded),
                        [...new Set(cards.map((x) => x.tin?.src))].join(", "),
                    );
                    check(
                        "the tin follows the theme",
                        cards.every((x) =>
                            x.tin?.src.startsWith(theme === "dark" ? "tin-dark-leaf" : "tin-light"),
                        ),
                        cards[0].tin?.src,
                    );
                    check(
                        "every card is at least 44px high and wide",
                        cards.every((x) => x.height >= 44 && x.width >= 44),
                        `smallest ${Math.min(...cards.map((x) => x.height))}px high`,
                    );
                    const body = await page.run(`getComputedStyle(document.body).backgroundColor`);
                    check(
                        "body, card and well colours are the theme's tokens",
                        body === rgb(want.body) &&
                            cards.every(
                                (x) => x.card === rgb(want.card) && x.well === rgb(want.well),
                            ),
                        `body ${body}, card ${cards[0].card}, well ${cards[0].well}`,
                    );
                    const hero = await page.run(`(() => {
                        const h1 = document.querySelector("main .cm-hero h1");
                        const tag = document.querySelector("main .cm-hero .cm-hero-tagline");
                        const box = h1?.getBoundingClientRect();
                        const tbox = tag?.getBoundingClientRect();
                        return {
                            word: h1?.textContent.trim() ?? "",
                            wordColor: h1 ? getComputedStyle(h1).color : "",
                            wordWide: box ? box.width > 0 && box.height > 0 : false,
                            wordSize: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0,
                            tagline: tag?.textContent.trim() ?? "",
                            tagColor: tag ? getComputedStyle(tag).color : "",
                            tagBelow: box && tbox ? tbox.top >= box.bottom - 1 : false,
                            tagSize: tag ? parseFloat(getComputedStyle(tag).fontSize) : 0,
                        };
                    })()`);
                    check("hero h1 is the word MATCHA", hero.word === "MATCHA", hero.word);
                    check(
                        "hero word is visible, in --hero-heading #345c36",
                        hero.wordWide && hero.wordColor === rgb("#345c36"),
                        `${hero.wordColor}, visible ${hero.wordWide}`,
                    );
                    check(
                        "hero word is giant and the tagline is smaller, under it",
                        hero.wordSize >= 56 && hero.tagSize < hero.wordSize / 2 && hero.tagBelow,
                        `word ${hero.wordSize}px, tagline ${hero.tagSize}px, below ${hero.tagBelow}`,
                    );
                    check("hero tagline is the approved copy", hero.tagline === HERO, hero.tagline);
                    check(
                        "hero tagline is --on-fill #1e3522",
                        hero.tagColor === rgb("#1e3522"),
                        hero.tagColor,
                    );
                    const overflow = await page.run(
                        `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
                    );
                    check("no horizontal scroll", overflow <= 0, `overflow ${overflow}px`);
                    screenshots.push(await shot(`catalog-${theme}-${width}`, { full: true }));

                    // The hero word must stay whole between the frame widths: its text ends at or
                    // left of the bowl and inside the hero. 992 and 1024 are where it broke.
                    for (const extra of [992, 1024, 1200]) {
                        await page.setWidth(extra);
                        await settle(page);
                        const fit = await page.run(`(() => {
                            const h1 = document.querySelector("main .cm-hero h1");
                            const range = document.createRange();
                            range.selectNodeContents(h1);
                            const text = range.getBoundingClientRect();
                            const bowl = document.querySelector("main .cm-hero-bowl").getBoundingClientRect();
                            const hero = document.querySelector("main .cm-hero").getBoundingClientRect();
                            return {
                                right: Math.round(text.right),
                                bowl: Math.round(bowl.left),
                                hero: Math.round(hero.right),
                                size: parseFloat(getComputedStyle(h1).fontSize),
                                scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                            };
                        })()`);
                        check(
                            `hero word MATCHA fits left of the bowl and inside the hero at ${extra}`,
                            fit.right <= fit.bowl && fit.right <= fit.hero && fit.scroll <= 0,
                            `${fit.size}px, text right ${fit.right}, bowl left ${fit.bowl}, hero right ${fit.hero}, scroll ${fit.scroll}`,
                        );
                    }
                    await page.setWidth(width);
                    await settle(page);

                    // AC3: card 2 opens its own product.
                    const second = list[1];
                    const detailSeen = net.responses.length;
                    await page.run(
                        `document.querySelectorAll(".cm-product-grid .cm-product-card")[1].click()`,
                    );
                    await page.until(
                        `location.pathname === ${q(`/products/${second._id}`)}`,
                        "the second card to open its product",
                        8000,
                    );
                    await page.waitFor(".cm-product-title", 15000);
                    await settle(page);
                    const detail = await json(await fetch(`${base}/products/${second._id}`));
                    const shown = await page.run(`({
                        h1: document.querySelector("main h1")?.textContent.trim(),
                        description: document.querySelector(".cm-product-info .cm-product-description")?.textContent.trim(),
                        price: document.querySelector(".cm-product-info .cm-product-price")?.textContent.trim(),
                        align: ["main h1", ".cm-product-info .cm-product-description", ".cm-product-info .cm-product-price", ".cm-guest-block p"].map((s) => { const el = document.querySelector(s); return el ? getComputedStyle(el).textAlign : null; }),
                        well: getComputedStyle(document.querySelector(".cm-product-well")).backgroundColor,
                        tin: (() => { const shown = [...document.querySelectorAll(".cm-product-well img")].filter((i) => getComputedStyle(i).display !== "none"); return shown.length === 1 && shown[0].complete && shown[0].naturalWidth > 0; })(),
                    })`);
                    const detailCall = net.responses
                        .slice(detailSeen)
                        .find((r) => r.url === `${base}/products/${second._id}`);
                    check(
                        "card 2 opens /products/<its _id>; h1, description, price equal GET /products/<id>",
                        shown.h1 === detail.name &&
                            shown.description === detail.description &&
                            shown.price === usd.format(detail.price),
                        JSON.stringify(shown),
                    );
                    check(
                        "only the product name is centred; description, price and guest message are left-aligned",
                        shown.align[0] === "center" &&
                            shown.align
                                .slice(1)
                                .every((a) => a === null || a === "start" || a === "left"),
                        shown.align.join("/"),
                    );
                    check(
                        "browser GET /products/<id> is 200",
                        detailCall?.status === 200,
                        `status ${detailCall?.status ?? "no call seen"}`,
                    );
                    check(
                        "product well uses the theme's wash and shows the tin",
                        shown.well === rgb(want.well) && shown.tin,
                        shown.well,
                    );

                    // AC4: guest sees the message and a Log in link, never Add to cart.
                    const guest = await page.run(`(() => {
                        const block = document.querySelector(".cm-guest-block");
                        const link = block?.querySelector("a");
                        const main = document.querySelector("main").textContent;
                        return {
                            message: block?.querySelector("p")?.textContent.trim() ?? null,
                            link: link ? { text: link.textContent.trim(), href: link.getAttribute("href"), height: Math.round(link.getBoundingClientRect().height) } : null,
                            addToCart: main.replace(${q(MESSAGE)}, "").toLowerCase().includes("add to cart"),
                            buttons: document.querySelectorAll("main button").length,
                            primaries: document.querySelectorAll("main .btn-primary").length,
                            back: document.querySelector(".cm-back")?.getAttribute("href"),
                            backHeight: Math.round(document.querySelector(".cm-back")?.getBoundingClientRect().height ?? 0),
                        };
                    })()`);
                    check(
                        "guest sees the exact account message",
                        guest.message === MESSAGE,
                        String(guest.message),
                    );
                    check(
                        "guest sees one primary Log in link to /login (44px+), no Add to cart text, no button",
                        guest.link?.text === "Log in" &&
                            guest.link.href === "/login" &&
                            guest.link.height >= 44 &&
                            guest.primaries === 1 &&
                            !guest.addToCart &&
                            guest.buttons === 0,
                        JSON.stringify(guest),
                    );
                    check(
                        "Back to shop link is / and at least 44px high",
                        guest.back === "/" && guest.backHeight >= 44,
                        `${guest.back}, ${guest.backHeight}px`,
                    );
                    const pOverflow = await page.run(
                        `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
                    );
                    check(
                        "product page: no horizontal scroll",
                        pOverflow <= 0,
                        `overflow ${pOverflow}px`,
                    );
                    check(
                        "no console errors on catalog and product page",
                        page.consoleErrors.length === errorsBefore,
                        page.consoleErrors.slice(errorsBefore, errorsBefore + 3).join(" | ") ||
                            "none",
                    );
                    screenshots.push(await shot(`product-guest-${theme}-${width}`, { full: true }));

                    await page.run(`document.querySelector(".cm-guest-block a").click()`);
                    await page.until(
                        `location.pathname === "/login"`,
                        "Log in to open /login",
                        8000,
                    );
                    check("Log in link lands on /login", true, await page.run(`location.pathname`));

                    await open(`/products/${second._id}`, ".cm-product-title");
                    await page.run(`document.querySelector(".cm-back").click()`);
                    await page.until(`location.pathname === "/"`, "Back to shop to reach /", 8000);
                    check("Back to shop returns to /", true, await page.run(`location.pathname`));

                    // Bad and unknown ids show the server's text.
                    await open("/products/nope", ".cm-error");
                    check(
                        "bad id shows Invalid product ID",
                        (await text(".cm-error")) === "Invalid product ID",
                        String(await text(".cm-error")),
                    );
                    await open("/products/000000000000000000000000", ".cm-error");
                    check(
                        "unknown id shows Product not found",
                        (await text(".cm-error")) === "Product not found",
                        String(await text(".cm-error")),
                    );

                    // A signed-in shopper sees neither the message nor a button.
                    const shopperLogin = await fetch(`${base}/users/login`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(seedLogin("shopper")),
                    });
                    const token = (await shopperLogin.json()).access;
                    await page.run(`localStorage.setItem("token", ${q(token)})`);
                    await open(`/products/${second._id}`, ".cm-product-title");
                    const shopper = await page.run(`({
                        message: document.querySelector("main").textContent.includes(${q(MESSAGE)}),
                        guestBlock: !!document.querySelector(".cm-guest-block"),
                        buttons: document.querySelectorAll("main button").length,
                        stepper: !!document.querySelector("main .cm-qty"),
                        logIn: [...document.querySelectorAll("main a")].some((x) => x.textContent.trim() === "Log in"),
                        nav: [...document.querySelectorAll(".cm-nav .navbar-nav > *")].map((el) => el.textContent.trim()),
                    })`);
                    check(
                        "seeded shopper: no account message, no Log in link, sees the stepper and ADD TO CART",
                        shopperLogin.status === 200 &&
                            !shopper.message &&
                            !shopper.guestBlock &&
                            !shopper.logIn &&
                            shopper.stepper &&
                            shopper.buttons === 3,
                        JSON.stringify(shopper),
                    );
                    await page.run(`localStorage.clear()`);
                }

                return { width, ok: checks.every((x) => x.ok), checks, screenshots };
            } finally {
                // Cleanup: the test products leave the shop (archived), the rest of the DB is untouched.
                for (const product of made) {
                    if (product?._id) await adminCall("PATCH", `/products/${product._id}/archive`);
                }
                net.close();
                await page.run(`localStorage.clear()`).catch(() => {});
            }
        },
    },
    "admin-products": {
        about: "Admin Products dashboard against the local server (list, ECA-15; add product, ECA-14; edit product, ECA-16; deactivate / activate, ECA-17): admin API makes two active products and one archived product; /admin (seed admin) lists exactly GET /products/all (active and inactive, same order and count), each row's name, description, USD price and Active/Inactive chip equal the API, table with NAME/DESCRIPTION/PRICE/STATUS at 1440, cards without a header at 390, Description column gone at 800, no sideways scroll, surface and chip colours are theme tokens; seeded shopper on /admin lands on / and the API answers 403; a 403 from the page's own GET /products/all sends the user to /; ADD PRODUCT opens the pop-up (dialog roles, labels, scrim, focus in, Esc and x close, focus back), an empty name, an empty description and a price of -1 each show an error and send no POST /products, a valid product is sent with the price as a JSON number and shows the green saved banner and the new row (name, description, USD price equal the API), price 0 is refused in the form with the line Price must be more than 0. and no POST and by the server (400, ECA-34), the server's 400 and 403 texts for what the client blocks; EDIT on a row opens the same pop-up titled EDIT PRODUCT with the fields equal to GET /products/:id, an empty name, an empty description, -1 and abc each show an error and send no PATCH, Cancel and Esc after typing change nothing and focus returns to that row's EDIT, a valid change sends one PATCH /products/<id>/update with the price as a JSON number, shows the saved banner and the new row (equal to the API, same document, no reload), price 0 is refused in the form with no PATCH and by the server (400, ECA-34), the server's PATCH answers (200/400/401/403/404 texts), Actions column at 1440 and cards with EDIT at 390 (44px hit area, no sideways scroll); the row switch (role=switch, aria-checked, named Deactivate <name> / Activate <name>, 44x44, track and knob colours are tokens, Tab focus rim, Space and Enter) sits right of EDIT at 1440 and on the price line at 390; a click sends one PATCH /products/<id>/archive (200), the chip turns Inactive with the green hidden banner, no reload and no second GET /products/all, the API says isActive false, GET /products/active (admin and no token) and / lose the product; a click sends PATCH .../activate (200), the chip turns Active, the API, GET /products/active and / have it again with the same values; the server's archive/activate answers (200 first and repeated, 401, 403, 404 { error } vs { message }, 500 for a malformed id); a 403 from the switch sends the user to /; light and dark.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (value) => JSON.stringify(value);
            const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
            const rgb = (hex) =>
                `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
            const COLOURS = {
                light: {
                    surface: "#fbf9f4",
                    chip: "#7db53c",
                    border: "#d9d3c4",
                    muted: "#56664f",
                    deep: "#1e3522",
                },
                dark: {
                    surface: "#326e43",
                    chip: "#8cc04a",
                    border: "#77a56a",
                    muted: "#e0e8d8",
                    deep: "#a9d46e",
                },
            };
            const ON_FILL = "#1e3522";
            const json = (res) => res.json();
            const tokenFor = async (role) => {
                const res = await fetch(`${base}/users/login`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(seedLogin(role)),
                });
                return { status: res.status, token: (await res.json()).access };
            };
            const admin = await tokenFor("admin");
            const shopper = await tokenFor("shopper");
            const call = (method, path, token, body) =>
                fetch(`${base}${path}`, {
                    method,
                    headers: {
                        "Content-Type": "application/json",
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: body ? JSON.stringify(body) : undefined,
                });
            const mark = randomBytes(3).toString("hex");
            const made = [];
            const make = async (letter, price) => {
                const res = await call("POST", "/products", admin.token, {
                    name: `ECA-15 ${letter} ${mark}`,
                    description: `ECA-15 description ${letter} ${mark}`,
                    price,
                });
                const product = await res.json();
                made.push(product);
                return { status: res.status, product };
            };
            const open = async (path, ready) => {
                await page.navigate(at(path));
                await page.waitFor(ready, 15000);
                await settle(page);
            };
            const rowsFacts = () =>
                page.run(`[...document.querySelectorAll(".cm-admin-table tbody tr")].map((row) => {
                    const r = row.getBoundingClientRect();
                    const chip = row.querySelector(".cm-chip");
                    const c = chip.getBoundingClientRect();
                    return {
                        name: row.querySelector(".cm-admin-name").textContent.trim(),
                        description: row.querySelector(".cm-admin-description").textContent.trim(),
                        price: row.querySelector(".cm-admin-price").textContent.trim(),
                        chip: chip.textContent.trim(),
                        chipClass: chip.className,
                        chipBg: getComputedStyle(chip).backgroundColor,
                        chipColor: getComputedStyle(chip).color,
                        chipBorder: getComputedStyle(chip).borderTopColor,
                        display: getComputedStyle(row).display,
                        rowBg: getComputedStyle(row).backgroundColor,
                        left: Math.round(r.left), top: Math.round(r.top),
                        width: Math.round(r.width), height: Math.round(r.height),
                        chipInside: c.left >= r.left - 1 && c.right <= r.right + 1 && c.top >= r.top - 1 && c.bottom <= r.bottom + 1,
                    };
                })`);
            const overflowNow = () =>
                page.run(
                    `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
                );

            try {
                const a = await make("A", 1234.5);
                // ECA-34S: the server refuses price 0, so the small-price product costs 0.5.
                const b = await make("B", 0.5);
                const c = await make("C", 99);
                const archived = await call(
                    "PATCH",
                    `/products/${c.product._id}/archive`,
                    admin.token,
                );
                checks.push({
                    check: "admin API: two products created (201), a third created and archived (200)",
                    ok:
                        admin.status === 200 &&
                        a.status === 201 &&
                        b.status === 201 &&
                        c.status === 201 &&
                        archived.status === 200,
                    detail: `login ${admin.status}, create ${a.status}/${b.status}/${c.status}, archive ${archived.status}`,
                });
                const noToken = await call("GET", "/products/all");
                const asShopper = await call("GET", "/products/all", shopper.token);
                checks.push({
                    check: "API: GET /products/all is 401 without a token and 403 for the seed shopper",
                    ok:
                        noToken.status === 401 &&
                        shopper.status === 200 &&
                        asShopper.status === 403 &&
                        (await json(asShopper)).message === "Action Forbidden",
                    detail: `${noToken.status} / ${asShopper.status}`,
                });

                // ECA-14: the server's answers for what the form blocks (the text the form shows on a 400).
                const good = { name: "ECA-14 api", description: "d", price: 1 };
                const tries = [
                    ["empty name", { ...good, name: "" }, "Name must be a non-empty string"],
                    [
                        "empty description",
                        { ...good, description: "" },
                        "Description must be a non-empty string",
                    ],
                    ["price -1", { ...good, price: -1 }, "Price must be a non-negative number"],
                    [
                        "price as text",
                        { ...good, price: "5" },
                        "Price must be a non-negative number",
                    ],
                ];
                for (const [label, body, text] of tries) {
                    const res = await call("POST", "/products", admin.token, body);
                    const got = await json(res);
                    checks.push({
                        check: `API: POST /products with ${label} is 400 { error: "${text}" }`,
                        ok: res.status === 400 && got.error === text,
                        detail: `${res.status} ${JSON.stringify(got)}`,
                    });
                }
                const asShopperPost = await call("POST", "/products", shopper.token, good);
                const noTokenPost = await call("POST", "/products", undefined, good);
                checks.push({
                    check: "API: POST /products is 401 without a token and 403 for the seed shopper",
                    ok: noTokenPost.status === 401 && asShopperPost.status === 403,
                    detail: `${noTokenPost.status} / ${asShopperPost.status}`,
                });

                // ECA-16: the server's answers for PATCH /products/:productId/update.
                const probe = (await make("P", 5)).product;
                const patchTo = (id, body, token = admin.token) =>
                    call("PATCH", `/products/${id}/update`, token, body);
                const okPatch = await patchTo(probe._id, {
                    name: `ECA-16 api ${mark}`,
                    description: "ECA-16 api description",
                    price: 12.5,
                });
                const okBody = await json(okPatch);
                const probeNow = await json(await call("GET", `/products/${probe._id}`));
                checks.push({
                    check: "API: PATCH /products/<id>/update is 200 { success: true, message } and GET /products/<id> shows the saved values",
                    ok:
                        okPatch.status === 200 &&
                        okBody.success === true &&
                        okBody.message === "Product updated successfully" &&
                        probeNow.name === `ECA-16 api ${mark}` &&
                        probeNow.description === "ECA-16 api description" &&
                        probeNow.price === 12.5,
                    detail: `${okPatch.status} ${JSON.stringify(okBody)}; price ${probeNow.price}`,
                });
                const patchTries = [
                    ["price as text", { price: "12.5" }, "Price must be a non-negative number"],
                    ["price -1", { price: -1 }, "Price must be a non-negative number"],
                    ["empty name", { name: "" }, "Name must be a non-empty string"],
                    [
                        "empty description",
                        { description: "" },
                        "Description must be a non-empty string",
                    ],
                ];
                for (const [label, body, text] of patchTries) {
                    const res = await patchTo(probe._id, body);
                    const got = await json(res);
                    checks.push({
                        check: `API: PATCH update with ${label} is 400 { error: "${text}" }`,
                        ok: res.status === 400 && got.error === text,
                        detail: `${res.status} ${JSON.stringify(got)}`,
                    });
                }
                const badId = await patchTo("not-an-id", { price: 1 });
                const noProduct = await patchTo("000000000000000000000000", { price: 1 });
                const noProductBody = await json(noProduct);
                const patchShopper = await patchTo(probe._id, { price: 1 }, shopper.token);
                const patchNoToken = await patchTo(probe._id, { price: 1 }, null);
                const probeAfter = await json(await call("GET", `/products/${probe._id}`));
                checks.push({
                    check: "API: PATCH update is 400 for a bad id, 404 { error: Product not found } for an unknown id, 403 for the seed shopper, 401 without a token; none of them changed the product",
                    ok:
                        badId.status === 400 &&
                        noProduct.status === 404 &&
                        noProductBody.error === "Product not found" &&
                        patchShopper.status === 403 &&
                        patchNoToken.status === 401 &&
                        probeAfter.price === 12.5,
                    detail: `${badId.status} / ${noProduct.status} / ${patchShopper.status} / ${patchNoToken.status}; price still ${probeAfter.price}`,
                });

                // ECA-17: the server's answers for PATCH /products/:productId/archive and /activate.
                const q17 = (await make("Q", 7)).product;
                const toggleCall = (action, id, token = admin.token) =>
                    call("PATCH", `/products/${id}/${action}`, token);
                const arch1 = await toggleCall("archive", q17._id);
                const arch1Body = await json(arch1);
                const arch2 = await toggleCall("archive", q17._id);
                const arch2Body = await json(arch2);
                const q17All = (await json(await call("GET", "/products/all", admin.token))).find(
                    (x) => x._id === q17._id,
                );
                checks.push({
                    check: "API: PATCH /products/<id>/archive is 200 { success: true, message: Product archived successfully }; a second archive is 200 { message: Product already archived, archivedProduct } with no success; /products/all says isActive false",
                    ok:
                        arch1.status === 200 &&
                        arch1Body.success === true &&
                        arch1Body.message === "Product archived successfully" &&
                        arch2.status === 200 &&
                        arch2Body.message === "Product already archived" &&
                        arch2Body.success === undefined &&
                        arch2Body.archivedProduct?._id === q17._id &&
                        q17All?.isActive === false,
                    detail: `${arch1.status} ${JSON.stringify(arch1Body)}; ${arch2.status} ${arch2Body.message}`,
                });
                const act1 = await toggleCall("activate", q17._id);
                const act1Body = await json(act1);
                const act2 = await toggleCall("activate", q17._id);
                const act2Body = await json(act2);
                const q17Now = await json(await call("GET", `/products/${q17._id}`));
                checks.push({
                    check: "API: PATCH /products/<id>/activate is 200 { success: true, message: Product activated successfully }; a second activate is 200 { message: Product already active, activateProduct } with no success; the product is isActive true again",
                    ok:
                        act1.status === 200 &&
                        act1Body.success === true &&
                        act1Body.message === "Product activated successfully" &&
                        act2.status === 200 &&
                        act2Body.message === "Product already active" &&
                        act2Body.success === undefined &&
                        act2Body.activateProduct?._id === q17._id &&
                        q17Now.isActive === true,
                    detail: `${act1.status} ${JSON.stringify(act1Body)}; ${act2.status} ${act2Body.message}`,
                });
                const none = "000000000000000000000000";
                const archBad = await toggleCall("archive", "abc");
                const actBad = await toggleCall("activate", "abc");
                const archNone = await toggleCall("archive", none);
                const archNoneBody = await json(archNone);
                const actNone = await toggleCall("activate", none);
                const actNoneBody = await json(actNone);
                checks.push({
                    check: "API: a malformed id is 500 { error: { message: Cast to ObjectId failed… } } on both (these two routes do not validate the id; the page never sends one); an unknown id is 404 { error: Product not found } on archive and 404 { message: Product not found } on activate",
                    ok:
                        archBad.status === 500 &&
                        /Cast to ObjectId/.test((await json(archBad)).error?.message ?? "") &&
                        actBad.status === 500 &&
                        /Cast to ObjectId/.test((await json(actBad)).error?.message ?? "") &&
                        archNone.status === 404 &&
                        archNoneBody.error === "Product not found" &&
                        actNone.status === 404 &&
                        actNoneBody.message === "Product not found" &&
                        actNoneBody.error === undefined,
                    detail: `${archBad.status}/${actBad.status}; archive ${archNone.status} ${JSON.stringify(archNoneBody)}; activate ${actNone.status} ${JSON.stringify(actNoneBody)}`,
                });
                const noTokenToggle = [
                    await toggleCall("archive", q17._id, null),
                    await toggleCall("activate", q17._id, null),
                ];
                const shopperToggle = [
                    await toggleCall("archive", q17._id, shopper.token),
                    await toggleCall("activate", q17._id, shopper.token),
                ];
                const q17After = await json(await call("GET", `/products/${q17._id}`));
                checks.push({
                    check: "API: archive and activate are 401 without a token and 403 for the seed shopper; neither changed the product",
                    ok:
                        noTokenToggle.every((r) => r.status === 401) &&
                        shopperToggle.every((r) => r.status === 403) &&
                        q17After.isActive === true,
                    detail: `${noTokenToggle.map((r) => r.status)} / ${shopperToggle.map((r) => r.status)}; isActive ${q17After.isActive}`,
                });

                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const want = COLOURS[theme];

                    await page.navigate(BASE);
                    await page.run(
                        `localStorage.clear(); localStorage.setItem("theme", "${theme}"); localStorage.setItem("token", ${q(admin.token)})`,
                    );
                    const errorsBefore = page.consoleErrors.length;
                    const seen = net.responses.length;
                    await open("/dashboard", ".cm-admin-table");
                    await page.waitFor(".cm-admin-table tbody tr", 15000);

                    // AC1: exactly the API's list, active and inactive.
                    const listRes = await call("GET", "/products/all", admin.token);
                    const list = await json(listRes);
                    const seenCall = net.responses
                        .slice(seen)
                        .find((r) => r.url === `${base}/products/all` && r.type !== "Preflight");
                    check(
                        "admin API GET /products/all is 200 and the browser's own call is 200",
                        listRes.status === 200 && seenCall?.status === 200,
                        `api ${listRes.status}, browser ${seenCall?.status ?? "no call seen"}`,
                    );
                    const rows = await rowsFacts();
                    check(
                        "rows are exactly the API's products (same set, same order, same count)",
                        JSON.stringify(rows.map((r) => r.name)) ===
                            JSON.stringify(list.map((p) => p.name)) && rows.length >= 3,
                        `${rows.length} rows, API ${list.length}`,
                    );
                    const byName = new Map(rows.map((r) => [r.name, r]));
                    check(
                        "both active products and the archived one are listed",
                        byName.has(a.product.name) &&
                            byName.has(b.product.name) &&
                            byName.has(c.product.name),
                        `${a.product.name}, ${b.product.name}, ${c.product.name}`,
                    );

                    // AC2 + AC5: chip, name, description, price per row, from the API.
                    const mismatches = rows.flatMap((r, i) => {
                        const p = list[i];
                        const same =
                            r.name === p.name &&
                            r.description === p.description &&
                            r.price === usd.format(p.price) &&
                            r.chip === (p.isActive ? "Active" : "Inactive") &&
                            r.chipClass.includes(
                                p.isActive ? "cm-chip-active" : "cm-chip-inactive",
                            );
                        return same ? [] : [`${i}: ${JSON.stringify(r)}`];
                    });
                    check(
                        "every row's name, description, USD price and chip equal the API",
                        mismatches.length === 0,
                        mismatches[0] ??
                            `${rows.length} rows match; ${a.product.name} ${usd.format(1234.5)}, ${b.product.name} ${usd.format(0.5)}`,
                    );
                    check(
                        "the live products show Active and the archived one shows Inactive",
                        byName.get(a.product.name)?.chip === "Active" &&
                            byName.get(b.product.name)?.chip === "Active" &&
                            byName.get(c.product.name)?.chip === "Inactive",
                        [a, b, c].map((x) => byName.get(x.product.name)?.chip).join("/"),
                    );

                    // AC4: layout per width.
                    const layout = await page.run(`(() => {
                        const head = document.querySelector(".cm-admin-table thead");
                        const table = document.querySelector(".cm-admin-table");
                        return {
                            h1: document.querySelector("main h1").textContent.trim(),
                            h1Color: getComputedStyle(document.querySelector("main h1")).color,
                            headDisplay: getComputedStyle(head).display,
                            headers: [...head.querySelectorAll("th")].filter((th) => getComputedStyle(th).display !== "none").map((th) => th.innerText.trim()),
                            tableBg: getComputedStyle(table).backgroundColor,
                            tableRadius: getComputedStyle(table).borderTopLeftRadius,
                            roles: [table.getAttribute("role"), table.querySelector("tbody tr").getAttribute("role"), table.querySelector("tbody td").getAttribute("role")],
                            controls: [...document.querySelectorAll("main button, main a, main input")].map((el) => el.getAttribute("role") === "switch" ? "switch" : el.textContent.trim()),
                        };
                    })()`);
                    check("h1 is Products", layout.h1 === "Products", layout.h1);
                    check(
                        "table, row and cell keep their ARIA roles",
                        layout.roles.join("/") === "table/row/cell",
                        layout.roles.join("/"),
                    );
                    check(
                        "controls in the list view: ADD PRODUCT, then EDIT and the switch per row",
                        layout.controls.length === 2 * rows.length + 1 &&
                            /^add product$/i.test(layout.controls[0]) &&
                            layout.controls
                                .slice(1)
                                .every((x, i) =>
                                    i % 2 === 0 ? /^edit$/i.test(x) : x === "switch",
                                ),
                        `${layout.controls.length} controls for ${rows.length} rows`,
                    );
                    if (width >= 768) {
                        check(
                            "header row shows NAME / DESCRIPTION / PRICE / STATUS / ACTIONS (Description from 1024)",
                            JSON.stringify(layout.headers) ===
                                JSON.stringify(
                                    width >= 1024
                                        ? ["NAME", "DESCRIPTION", "PRICE", "STATUS", "ACTIONS"]
                                        : ["NAME", "PRICE", "STATUS", "ACTIONS"],
                                ),
                            layout.headers.join(" / "),
                        );
                        check(
                            "rows are table rows inside a rounded panel in the surface colour",
                            rows.every((r) => r.display === "table-row") &&
                                layout.tableBg === rgb(want.surface) &&
                                parseFloat(layout.tableRadius) >= 14,
                            `row ${rows[0].display}, panel ${layout.tableBg}, radius ${layout.tableRadius}`,
                        );
                    } else {
                        check(
                            "no table header; one card per row, stacked, same width, chip inside the card",
                            layout.headDisplay === "none" &&
                                rows.every((r) => r.display === "grid") &&
                                rows.every(
                                    (r, i) =>
                                        i === 0 || r.top >= rows[i - 1].top + rows[i - 1].height,
                                ) &&
                                rows.every(
                                    (r) => r.left === rows[0].left && r.width === rows[0].width,
                                ) &&
                                rows.every((r) => r.chipInside),
                            `head ${layout.headDisplay}, row ${rows[0].display}, card ${rows[0].width}x${rows[0].height}`,
                        );
                        check(
                            "cards use the surface colour",
                            rows.every((r) => r.rowBg === rgb(want.surface)),
                            rows[0].rowBg,
                        );
                    }

                    // AC7: chip colours are the tokens.
                    const live = byName.get(a.product.name);
                    const dead = byName.get(c.product.name);
                    check(
                        `Active chip is --tertiary ${want.chip} with --on-fill text`,
                        live.chipBg === rgb(want.chip) && live.chipColor === rgb(ON_FILL),
                        `${live.chipBg} on ${live.chipColor}`,
                    );
                    check(
                        "Inactive chip is outlined: --border line, --text-muted text, no fill",
                        dead.chipBorder === rgb(want.border) &&
                            dead.chipColor === rgb(want.muted) &&
                            dead.chipBg === "rgba(0, 0, 0, 0)",
                        `${dead.chipBorder}, ${dead.chipColor}, ${dead.chipBg}`,
                    );
                    check(
                        "h1 is --primary",
                        layout.h1Color === (theme === "dark" ? rgb("#8cc04a") : rgb("#345c36")),
                        layout.h1Color,
                    );
                    check(
                        "no horizontal scroll",
                        (await overflowNow()) <= 0,
                        `${await overflowNow()}px`,
                    );
                    check(
                        "no console errors on the list",
                        page.consoleErrors.length === errorsBefore,
                        page.consoleErrors.slice(errorsBefore, errorsBefore + 3).join(" | ") ||
                            "none",
                    );
                    screenshots.push(
                        await shot(`admin-products-${theme}-${width}`, { full: true }),
                    );

                    // AC4: the Description column drops between 768 and 1023 and is back at 1024.
                    if (theme === "light") {
                        for (const extra of [800, 1024]) {
                            await page.setWidth(extra);
                            await settle(page);
                            const cols = await page.run(`({
                                heads: [...document.querySelectorAll(".cm-admin-table thead th")].filter((th) => getComputedStyle(th).display !== "none").map((th) => th.innerText.trim()),
                                cells: getComputedStyle(document.querySelector(".cm-admin-description")).display,
                                scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                            })`);
                            const wide = extra >= 1024;
                            check(
                                `at ${extra}: Description column ${wide ? "shown" : "hidden"}, header and cells together, no sideways scroll`,
                                cols.heads.includes("DESCRIPTION") === wide &&
                                    (cols.cells !== "none") === wide &&
                                    cols.scroll <= 0,
                                `${cols.heads.join(" / ")}; cell ${cols.cells}; scroll ${cols.scroll}`,
                            );
                        }
                        await page.setWidth(width);
                        await settle(page);
                    }

                    // ECA-14: ADD PRODUCT opens the pop-up; bad forms send nothing; good forms save.
                    const posts = () =>
                        net.requests.filter(
                            (r) => r.method === "POST" && r.url === `${base}/products`,
                        );
                    const listCalls = () =>
                        net.responses.filter(
                            (r) => r.url === `${base}/products/all` && r.type !== "Preflight",
                        ).length;
                    const colour = (value) => {
                        // Chrome may report color-mix() as color(srgb r g b / a): normalise to rgba.
                        const m =
                            /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(
                                value,
                            );
                        if (!m) return value;
                        const [r, g, b] = [m[1], m[2], m[3]].map((n) =>
                            Math.round(Number(n) * 255),
                        );
                        return `rgba(${r}, ${g}, ${b}, ${Number(m[4] ?? 1)})`;
                    };
                    const scrimWant = (hex) => {
                        const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
                        return `rgba(${r}, ${g}, ${b}, 0.4)`;
                    };
                    const openForm = async () => {
                        await page.run(`(() => {
                            const btn = [...document.querySelectorAll("main .cm-admin-head button")].find((b) => /add product/i.test(b.textContent));
                            btn.focus();
                            btn.click();
                        })()`);
                        await page.waitFor("[role=dialog]", 5000);
                        await sleep(150);
                    };
                    const fillForm = (name, description, price) =>
                        page.run(`(() => {
                            const set = (id, value) => {
                                const el = document.querySelector(id);
                                el.value = value;
                                el.dispatchEvent(new Event("input", { bubbles: true }));
                            };
                            set("#product-name", ${q(name)});
                            set("#product-description", ${q(description)});
                            set("#product-price", ${q(price)});
                        })()`);
                    const submitForm = async () => {
                        await page.run(
                            `document.querySelector("[role=dialog] button[type=submit]").click()`,
                        );
                        await sleep(500);
                    };
                    const formFacts = () =>
                        page.run(`(() => {
                            const d = document.querySelector("[role=dialog]");
                            const r = d.getBoundingClientRect();
                            const scrim = document.querySelector(".cm-modal-scrim");
                            const errs = [...d.querySelectorAll(".cm-field-error")].map((e) => e.textContent.trim());
                            const invalid = [...d.querySelectorAll("[aria-invalid=true]")].map((e) => e.id);
                            return {
                                role: d.getAttribute("role"),
                                modal: d.getAttribute("aria-modal"),
                                title: document.getElementById(d.getAttribute("aria-labelledby"))?.textContent.trim(),
                                labels: [...d.querySelectorAll("label")].map((l) => l.textContent.trim()),
                                buttons: [...d.querySelectorAll(".cm-modal-actions button")].map((b) => b.textContent.trim()),
                                hits: [...d.querySelectorAll("button")].map((b) => { const x = b.getBoundingClientRect(); return [Math.round(x.width), Math.round(x.height)]; }),
                                left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: Math.round(r.width),
                                scrim: getComputedStyle(scrim).backgroundColor,
                                scrimFixed: getComputedStyle(scrim).position,
                                modalBg: getComputedStyle(d).backgroundColor,
                                focus: document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName,
                                inert: !!document.querySelector(".cm-admin [inert]"),
                                bodyOverflow: getComputedStyle(document.body).overflow,
                                errs, invalid,
                                banner: d.querySelector(".cm-banner-error")?.textContent.trim() ?? null,
                                scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                                vw: document.documentElement.clientWidth,
                            };
                        })()`);

                    // AC4: header row and ADD PRODUCT placement.
                    const head = await page.run(`(() => {
                        const h1 = document.querySelector(".cm-admin-head h1").getBoundingClientRect();
                        const b = document.querySelector(".cm-admin-head button").getBoundingClientRect();
                        const main = document.querySelector(".cm-admin").getBoundingClientRect();
                        return { h1: [h1.left, h1.top, h1.bottom].map(Math.round), btn: [b.left, b.right, b.top, b.width, b.height].map(Math.round), main: [main.left, main.right].map(Math.round) };
                    })()`);
                    check(
                        width >= 768
                            ? "ADD PRODUCT sits at the right end of the header row, level with the heading"
                            : "ADD PRODUCT is full width under the heading",
                        width >= 768
                            ? Math.abs(head.btn[1] - head.main[1]) <= 1 && head.btn[2] < head.h1[2]
                            : head.btn[2] >= head.h1[2] &&
                                  Math.abs(head.btn[3] - (head.main[1] - head.main[0])) <= 1,
                        JSON.stringify(head),
                    );
                    check(
                        "ADD PRODUCT is at least 44px tall",
                        head.btn[4] >= 44,
                        `${head.btn[4]}px`,
                    );

                    // AC5: opens the shared pop-up.
                    await openForm();
                    let f = await formFacts();
                    check(
                        "ADD PRODUCT opens a modal dialog titled ADD PRODUCT with NAME / DESCRIPTION / PRICE (USD) and CANCEL + ADD PRODUCT",
                        f.role === "dialog" &&
                            f.modal === "true" &&
                            /^add product$/i.test(f.title) &&
                            JSON.stringify(f.labels.map((x) => x.toUpperCase())) ===
                                JSON.stringify(["NAME", "DESCRIPTION", "PRICE (USD)"]) &&
                            JSON.stringify(f.buttons.map((x) => x.toUpperCase())) ===
                                JSON.stringify(["CANCEL", "ADD PRODUCT"]),
                        JSON.stringify({ t: f.title, l: f.labels, b: f.buttons }),
                    );
                    check(
                        "focus is on NAME, the page behind is inert, the page does not scroll",
                        f.focus === "product-name" && f.inert && f.bodyOverflow === "hidden",
                        `focus ${f.focus}, inert ${f.inert}, body overflow ${f.bodyOverflow}`,
                    );
                    check(
                        "scrim is --primary-deep at 40% and covers the viewport",
                        colour(f.scrim) === scrimWant(want.deep) && f.scrimFixed === "fixed",
                        `${colour(f.scrim)} want ${scrimWant(want.deep)}`,
                    );
                    check(
                        "modal is the surface colour and every button is at least 44x44",
                        f.modalBg === rgb(want.surface) &&
                            f.hits.every(([w, h]) => w >= 44 && h >= 44),
                        `${f.modalBg}; ${JSON.stringify(f.hits)}`,
                    );
                    check(
                        width >= 768
                            ? "modal is 560px wide and centred"
                            : "modal is an inset sheet: 12px from each side, near the top",
                        width >= 768
                            ? f.width === 560 && Math.abs(f.left - (f.vw - f.right)) <= 1
                            : f.left === 12 && f.vw - f.right === 12 && f.top <= 24,
                        `left ${f.left}, right gap ${f.vw - f.right}, width ${f.width}, top ${f.top}`,
                    );
                    check("no sideways scroll with the form open", f.scroll <= 0, `${f.scroll}px`);
                    screenshots.push(await shot(`admin-add-form-${theme}-${width}`));

                    // AC3: each bad form shows an error and sends no POST /products.
                    const postsBefore = posts().length;
                    const bad = [
                        ["empty name", ["", "Shaded.", "5"], "product-name", "Name is required."],
                        [
                            "empty description",
                            ["ECA-14 bad", "   ", "5"],
                            "product-description",
                            "Description is required.",
                        ],
                        [
                            "price -1",
                            ["ECA-14 bad", "Shaded.", "-1"],
                            "product-price",
                            "Price must be more than 0.",
                        ],
                        [
                            "price 0",
                            ["ECA-14 bad", "Shaded.", "0"],
                            "product-price",
                            "Price must be more than 0.",
                        ],
                        [
                            "price abc",
                            ["ECA-14 bad", "Shaded.", "abc"],
                            "product-price",
                            "Price must be a number.",
                        ],
                    ];
                    for (const [label, values, id, text] of bad) {
                        await fillForm(...values);
                        await submitForm();
                        f = await formFacts();
                        check(
                            `${label}: error "${text}" on the field, aria-invalid, form stays open, focus on the field`,
                            f.errs.length === 1 &&
                                f.errs[0] === text &&
                                f.invalid.length === 1 &&
                                f.invalid[0] === id &&
                                f.focus === id,
                            JSON.stringify({ errs: f.errs, invalid: f.invalid, focus: f.focus }),
                        );
                    }
                    check(
                        "the bad forms (empty name, empty description, -1, 0, abc) sent no POST /products (Network requests)",
                        posts().length === postsBefore,
                        `${posts().length - postsBefore} POST requests`,
                    );
                    await fillForm("", "", "-1");
                    await submitForm();
                    f = await formFacts();
                    check(
                        "all three bad at once: three errors, still no POST",
                        f.errs.length === 3 && posts().length === postsBefore,
                        JSON.stringify(f.errs),
                    );
                    screenshots.push(await shot(`admin-add-errors-${theme}-${width}`));

                    // AC5: Esc closes, focus returns to ADD PRODUCT; then the x and CANCEL do the same.
                    const closeWith = async (how) => {
                        await page.run(
                            how === "esc"
                                ? `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`
                                : how === "x"
                                  ? `document.querySelector(".cm-modal-close").click()`
                                  : `document.querySelector(".cm-modal-actions .btn-secondary").click()`,
                        );
                        await sleep(300);
                        return page.run(`({
                            open: !!document.querySelector("[role=dialog]"),
                            focus: document.activeElement?.textContent.trim(),
                            inert: !!document.querySelector(".cm-admin [inert]"),
                            overflow: getComputedStyle(document.body).overflow,
                        })`);
                    };
                    for (const how of ["esc", "x", "cancel"]) {
                        const closed = await closeWith(how);
                        check(
                            `${how === "esc" ? "Esc" : how === "x" ? "the x" : "CANCEL"} closes the form, focus returns to ADD PRODUCT, the page is live again`,
                            !closed.open &&
                                /^add product$/i.test(closed.focus) &&
                                !closed.inert &&
                                closed.overflow !== "hidden",
                            JSON.stringify(closed),
                        );
                        await openForm();
                    }
                    f = await formFacts();
                    check(
                        "reopened form is empty",
                        f.errs.length === 0 &&
                            (await page.run(`document.querySelector("#product-name").value`)) ===
                                "",
                        JSON.stringify(f.errs),
                    );
                    await closeWith("esc");

                    // AC2 + AC5 + AC6: a valid product, sent with the price as a JSON number.
                    const nameA = `ECA-14 ${theme} ${width} ${mark}`;
                    const descA = `ECA-14 description ${theme} ${width} ${mark}`;
                    const listBefore = listCalls();
                    const sentBefore = posts().length;
                    const respBefore = net.responses.length;
                    await openForm();
                    await fillForm(`  ${nameA}  `, descA, "24.5");
                    await submitForm();
                    await page.waitFor(".cm-saved", 10000);
                    await sleep(500);
                    const sent = posts().slice(sentBefore);
                    const body = sent[0]?.postData ? JSON.parse(sent[0].postData) : null;
                    const created = net.responses
                        .slice(respBefore)
                        .find((r) => r.url === `${base}/products` && r.type !== "Preflight");
                    check(
                        "exactly one POST /products, body price is a JSON number, name is trimmed",
                        sent.length === 1 &&
                            body !== null &&
                            typeof body.price === "number" &&
                            body.price === 24.5 &&
                            body.name === nameA &&
                            body.description === descA,
                        JSON.stringify(body),
                    );
                    check(
                        "the browser's POST /products answered 201",
                        created?.status === 201,
                        created?.status ?? "no POST response seen",
                    );
                    const afterList = await json(await call("GET", "/products/all", admin.token));
                    const mine = afterList.find((p) => p.name === nameA);
                    if (mine) made.push(mine);
                    check(
                        "API: the new product is in GET /products/all, active, with the sent price",
                        !!mine &&
                            mine.isActive === true &&
                            mine.price === 24.5 &&
                            mine.description === descA,
                        JSON.stringify(
                            mine ? { price: mine.price, isActive: mine.isActive } : null,
                        ),
                    );
                    const saved = await page.run(`(() => {
                        const el = document.querySelector(".cm-saved");
                        const t = document.querySelector(".cm-admin-table").getBoundingClientRect();
                        const b = el.getBoundingClientRect();
                        const cs = getComputedStyle(el);
                        return {
                            text: el.textContent.trim(), role: el.getAttribute("role"),
                            bg: cs.backgroundColor, color: cs.color,
                            above: b.bottom <= t.top, left: Math.round(b.left), right: Math.round(b.right),
                            tableLeft: Math.round(t.left), tableRight: Math.round(t.right),
                            open: !!document.querySelector("[role=dialog]"),
                            inert: !!document.querySelector(".cm-admin [inert]"),
                            focus: document.activeElement?.textContent.trim(),
                        };
                    })()`);
                    check(
                        `green banner "${nameA} saved." above the table, same width, --tertiary with --on-fill text, role=status`,
                        saved.text === `${nameA} saved.` &&
                            saved.role === "status" &&
                            saved.bg === rgb(want.chip) &&
                            saved.color === rgb(ON_FILL) &&
                            saved.above &&
                            saved.left === saved.tableLeft &&
                            saved.right === saved.tableRight,
                        JSON.stringify(saved),
                    );
                    check(
                        "the form closed, the page is live, focus is back on ADD PRODUCT",
                        !saved.open && !saved.inert && /^add product$/i.test(saved.focus),
                        JSON.stringify({
                            open: saved.open,
                            inert: saved.inert,
                            focus: saved.focus,
                        }),
                    );
                    check(
                        "the list was fetched again without a reload (one more GET /products/all)",
                        listCalls() === listBefore + 1,
                        `${listCalls() - listBefore} more list calls`,
                    );
                    const rowsAfter = await rowsFacts();
                    const row = rowsAfter.find((r) => r.name === nameA);
                    check(
                        "the new row shows the same name, description and USD price as the API",
                        !!row &&
                            row.description === descA &&
                            row.price === usd.format(24.5) &&
                            row.chip === "Active",
                        JSON.stringify(row ? { price: row.price, chip: row.chip } : null),
                    );
                    check(
                        "rows are exactly the API's list again (same set, same order)",
                        JSON.stringify(rowsAfter.map((r) => r.name)) ===
                            JSON.stringify(afterList.map((p) => p.name)),
                        `${rowsAfter.length} rows, API ${afterList.length}`,
                    );
                    screenshots.push(await shot(`admin-saved-${theme}-${width}`, { full: true }));

                    // ECA-34 AC2 / AC10 / AC11: price 0 is refused in the form (no POST), and the server refuses it too.
                    const nameZ = `ECA-14 zero ${theme} ${width} ${mark}`;
                    await openForm();
                    const zeroPostsBefore = posts().length;
                    await fillForm(nameZ, `ECA-14 free ${mark}`, "0");
                    await submitForm();
                    f = await formFacts();
                    check(
                        'price 0: the form shows "Price must be more than 0." on the price field, stays open, sends no POST /products',
                        f.errs.length === 1 &&
                            f.errs[0] === "Price must be more than 0." &&
                            f.invalid.join() === "product-price" &&
                            posts().length === zeroPostsBefore &&
                            (await page.run(`!!document.querySelector("[role=dialog]")`)),
                        JSON.stringify({
                            errs: f.errs,
                            invalid: f.invalid,
                            posts: posts().length - zeroPostsBefore,
                        }),
                    );
                    screenshots.push(await shot(`admin-price-error-${theme}-${width}`));
                    await closeWith("esc");
                    const zeroApi = await call("POST", "/products", admin.token, {
                        name: nameZ,
                        description: `ECA-14 free ${mark}`,
                        price: 0,
                    });
                    const zeroApiBody = await json(zeroApi);
                    check(
                        'API: POST /products with price 0 is 400 { error: "Price must be more than 0." } and makes no product',
                        zeroApi.status === 400 &&
                            zeroApiBody?.error === "Price must be more than 0." &&
                            !(await json(await call("GET", "/products/all", admin.token))).some(
                                (p) => p.name === nameZ,
                            ),
                        `${zeroApi.status} ${JSON.stringify(zeroApiBody)}`,
                    );
                    // ECA-16: EDIT opens the same pop-up in edit mode.
                    const nameE = `ECA-16 ${theme} ${width} ${mark}`;
                    const madeE = await call("POST", "/products", admin.token, {
                        name: nameE,
                        description: `ECA-16 description ${theme} ${width} ${mark}`,
                        price: 38,
                    });
                    const productE = await json(madeE);
                    if (productE?._id) made.push(productE);
                    check(
                        "admin API: the product to edit was created (201)",
                        madeE.status === 201 && !!productE._id,
                        `${madeE.status}`,
                    );
                    await open("/dashboard", ".cm-admin-table");
                    await page.waitFor(".cm-admin-table tbody tr", 15000);
                    await page.run(`window.__eca16 = "same document"`);
                    const patches = () =>
                        net.requests.filter(
                            (r) => r.method === "PATCH" && r.url.endsWith("/update"),
                        );
                    const patchesBefore = patches().length;
                    const rowFor = (name) =>
                        `[...document.querySelectorAll(".cm-admin-table tbody tr")].find((r) => r.querySelector(".cm-admin-name").textContent.trim() === ${q(name)})`;
                    const openEdit = async (name) => {
                        await page.run(`(() => {
                            const btn = (${rowFor(name)}).querySelector(".cm-admin-edit");
                            btn.focus();
                            btn.click();
                        })()`);
                        await page.waitFor("[role=dialog]", 5000);
                        await sleep(150);
                    };
                    const fieldValues = () =>
                        page.run(`({
                            name: document.querySelector("#product-name").value,
                            description: document.querySelector("#product-description").value,
                            price: document.querySelector("#product-price").value,
                        })`);
                    const apiOne = async (id) => json(await call("GET", `/products/${id}`));
                    const focusLabel = () =>
                        page.run(`document.activeElement?.getAttribute("aria-label") ?? null`);

                    await openEdit(nameE);
                    f = await formFacts();
                    let values = await fieldValues();
                    let now = await apiOne(productE._id);
                    check(
                        "EDIT opens a modal dialog titled EDIT PRODUCT with NAME / DESCRIPTION / PRICE (USD) and CANCEL + SAVE CHANGES",
                        f.role === "dialog" &&
                            f.modal === "true" &&
                            /^edit product$/i.test(f.title) &&
                            JSON.stringify(f.labels.map((x) => x.toUpperCase())) ===
                                JSON.stringify(["NAME", "DESCRIPTION", "PRICE (USD)"]) &&
                            JSON.stringify(f.buttons.map((x) => x.toUpperCase())) ===
                                JSON.stringify(["CANCEL", "SAVE CHANGES"]),
                        JSON.stringify({ t: f.title, l: f.labels, b: f.buttons }),
                    );
                    check(
                        "the fields hold GET /products/<id>: name, description, price as 38.00",
                        values.name === now.name &&
                            values.description === now.description &&
                            values.price === Number(now.price).toFixed(2) &&
                            values.price === "38.00",
                        JSON.stringify(values),
                    );
                    check(
                        "focus is on NAME, the page behind is inert, every dialog button is at least 44x44, no sideways scroll",
                        f.focus === "product-name" &&
                            f.inert &&
                            f.hits.every(([w, h]) => w >= 44 && h >= 44) &&
                            f.scroll <= 0,
                        `focus ${f.focus}, inert ${f.inert}, ${JSON.stringify(f.hits)}, scroll ${f.scroll}`,
                    );
                    screenshots.push(await shot(`admin-edit-form-${theme}-${width}`));

                    // AC3: bad values show an error and send no PATCH.
                    const badEdit = [
                        ["empty name", ["", nameE, "5"], "product-name", "Name is required."],
                        [
                            "empty description",
                            [nameE, "   ", "5"],
                            "product-description",
                            "Description is required.",
                        ],
                        [
                            "price -1",
                            [nameE, "Shaded.", "-1"],
                            "product-price",
                            "Price must be more than 0.",
                        ],
                        [
                            "price 0",
                            [nameE, "Shaded.", "0"],
                            "product-price",
                            "Price must be more than 0.",
                        ],
                        [
                            "price abc",
                            [nameE, "Shaded.", "abc"],
                            "product-price",
                            "Price must be a number.",
                        ],
                    ];
                    for (const [label, vals, id, text] of badEdit) {
                        await fillForm(...vals);
                        await submitForm();
                        f = await formFacts();
                        check(
                            `edit with ${label}: error "${text}" on the field, aria-invalid, form stays open, focus on the field`,
                            f.errs.length === 1 &&
                                f.errs[0] === text &&
                                f.invalid.length === 1 &&
                                f.invalid[0] === id &&
                                f.focus === id,
                            JSON.stringify({ errs: f.errs, invalid: f.invalid, focus: f.focus }),
                        );
                    }
                    check(
                        "the five bad edits (empty name, empty description, -1, 0, abc) sent no PATCH (Network requests)",
                        patches().length === patchesBefore,
                        `${patches().length - patchesBefore} PATCH requests`,
                    );
                    await fillForm("", "", "-1");
                    await submitForm();
                    f = await formFacts();
                    check(
                        "all three bad at once: three errors, still no PATCH",
                        f.errs.length === 3 && patches().length === patchesBefore,
                        JSON.stringify(f.errs),
                    );
                    screenshots.push(await shot(`admin-edit-errors-${theme}-${width}`));

                    // AC1: Cancel and Esc after typing change nothing; focus returns to that row's EDIT.
                    for (const how of ["esc", "cancel"]) {
                        await fillForm("Typed and dropped", "Typed text", "1");
                        const closed = await closeWith(how);
                        now = await apiOne(productE._id);
                        const rowNow = (await rowsFacts()).find((r) => r.name === nameE);
                        check(
                            `${how === "esc" ? "Esc" : "CANCEL"} after typing: form closed, focus back on Edit ${nameE}, row and API unchanged, no PATCH`,
                            !closed.open &&
                                !closed.inert &&
                                (await focusLabel()) === `Edit ${nameE}` &&
                                now.name === nameE &&
                                rowNow?.price === usd.format(38) &&
                                patches().length === patchesBefore,
                            JSON.stringify({ closed, focus: await focusLabel() }),
                        );
                        await openEdit(nameE);
                        values = await fieldValues();
                        check(
                            `reopened after ${how === "esc" ? "Esc" : "CANCEL"}: fields are the saved values again (typed text did not leak)`,
                            values.name === nameE && values.price === "38.00",
                            JSON.stringify(values),
                        );
                    }

                    // AC2 + AC5 + AC6: a valid change, one PATCH, price as a JSON number.
                    const nameN = `ECA-16 edited ${theme} ${width} ${mark}`;
                    const descN = `ECA-16 new description ${theme} ${width} ${mark}`;
                    const listBeforeEdit = listCalls();
                    const respBeforeEdit = net.responses.length;
                    await fillForm(`  ${nameN}  `, descN, "19.5");
                    await submitForm();
                    await page.waitFor(".cm-saved", 10000);
                    await sleep(500);
                    const sentEdit = patches().slice(patchesBefore);
                    const editBody = sentEdit[0]?.postData
                        ? JSON.parse(sentEdit[0].postData)
                        : null;
                    const patched = net.responses
                        .slice(respBeforeEdit)
                        .find(
                            (r) =>
                                r.url === `${base}/products/${productE._id}/update` &&
                                r.type !== "Preflight",
                        );
                    check(
                        "exactly one PATCH to /products/<id>/update, body price is a JSON number, name is trimmed",
                        sentEdit.length === 1 &&
                            sentEdit[0].url === `${base}/products/${productE._id}/update` &&
                            editBody !== null &&
                            typeof editBody.price === "number" &&
                            editBody.price === 19.5 &&
                            editBody.name === nameN &&
                            editBody.description === descN,
                        JSON.stringify(editBody),
                    );
                    check(
                        "the browser's PATCH answered 200",
                        patched?.status === 200,
                        patched?.status ?? "no PATCH response seen",
                    );
                    now = await apiOne(productE._id);
                    const allNow = await json(await call("GET", "/products/all", admin.token));
                    const inAll = allNow.find((x) => x._id === productE._id);
                    check(
                        "API: GET /products/<id> and /products/all show the new name, description and price 19.5",
                        now.name === nameN &&
                            now.description === descN &&
                            now.price === 19.5 &&
                            inAll?.name === nameN &&
                            inAll?.price === 19.5 &&
                            now.isActive === true,
                        JSON.stringify({ price: now.price, isActive: now.isActive }),
                    );
                    const savedE = await page.run(`(() => {
                        const el = document.querySelector(".cm-saved");
                        const t = document.querySelector(".cm-admin-table").getBoundingClientRect();
                        const b = el.getBoundingClientRect();
                        const cs = getComputedStyle(el);
                        return {
                            text: el.textContent.trim(), role: el.getAttribute("role"),
                            bg: cs.backgroundColor, color: cs.color, above: b.bottom <= t.top,
                            open: !!document.querySelector("[role=dialog]"),
                            inert: !!document.querySelector(".cm-admin [inert]"),
                            sameDocument: window.__eca16 === "same document",
                        };
                    })()`);
                    check(
                        `green banner "${nameN} saved." above the table (--tertiary, --on-fill text, role=status), the form closed, the page is live`,
                        savedE.text === `${nameN} saved.` &&
                            savedE.role === "status" &&
                            savedE.bg === rgb(want.chip) &&
                            savedE.color === rgb(ON_FILL) &&
                            savedE.above &&
                            !savedE.open &&
                            !savedE.inert,
                        JSON.stringify(savedE),
                    );
                    check(
                        "no page reload: same document, one more GET /products/all, focus back on the row's EDIT",
                        savedE.sameDocument &&
                            listCalls() === listBeforeEdit + 1 &&
                            (await focusLabel()) === `Edit ${nameN}`,
                        `same document ${savedE.sameDocument}, ${listCalls() - listBeforeEdit} more list calls, focus ${await focusLabel()}`,
                    );
                    const rowsEdit = await rowsFacts();
                    const rowN = rowsEdit.find((r) => r.name === nameN);
                    check(
                        "the row shows the same name, description and USD price as the API; the old name is gone",
                        !!rowN &&
                            rowN.description === descN &&
                            rowN.price === usd.format(19.5) &&
                            rowN.chip === "Active" &&
                            !rowsEdit.some((r) => r.name === nameE),
                        JSON.stringify(rowN ? { price: rowN.price, chip: rowN.chip } : null),
                    );
                    check(
                        "rows are exactly the API's list again (same set, same order)",
                        JSON.stringify(rowsEdit.map((r) => r.name)) ===
                            JSON.stringify(allNow.map((x) => x.name)),
                        `${rowsEdit.length} rows, API ${allNow.length}`,
                    );
                    screenshots.push(
                        await shot(`admin-edit-saved-${theme}-${width}`, { full: true }),
                    );

                    // AC6: layout of the Actions column (desktop) and of the card (mobile).
                    const lay = await page.run(`(() => {
                        const row = ${rowFor(nameN)};
                        const r = row.getBoundingClientRect();
                        const btn = row.querySelector(".cm-admin-edit").getBoundingClientRect();
                        const chip = row.querySelector(".cm-chip").getBoundingClientRect();
                        const price = row.querySelector(".cm-admin-price").getBoundingClientRect();
                        const edit = row.querySelector(".cm-admin-edit");
                        const th = [...document.querySelectorAll(".cm-admin-table thead th")].find((x) => x.textContent.trim().toUpperCase() === "ACTIONS");
                        return {
                            btn: [btn.left, btn.right, btn.top, btn.bottom, btn.width, btn.height].map(Math.round),
                            row: [r.left, r.right, r.top, r.bottom].map(Math.round),
                            chipRight: Math.round(chip.right),
                            priceMid: Math.round(price.top + price.height / 2),
                            btnMid: Math.round(btn.top + btn.height / 2),
                            btnColor: getComputedStyle(edit).color,
                            nameColor: getComputedStyle(row.querySelector(".cm-admin-name")).color,
                            btnBg: getComputedStyle(edit).backgroundColor,
                            thVisible: !!th && getComputedStyle(th).display !== "none",
                            thRight: th ? Math.round(th.getBoundingClientRect().right) : null,
                            scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                        };
                    })()`);
                    check(
                        "EDIT is at least 44x44, uses the text token, has no fill, and the page has no sideways scroll",
                        lay.btn[4] >= 44 &&
                            lay.btn[5] >= 44 &&
                            lay.btnColor === lay.nameColor &&
                            lay.btnBg === "rgba(0, 0, 0, 0)" &&
                            lay.scroll <= 0,
                        JSON.stringify(lay),
                    );
                    if (width >= 768) {
                        check(
                            "ACTIONS header is shown and EDIT sits in that column, right of the status chip, inside the row",
                            lay.thVisible &&
                                lay.btn[0] >= lay.chipRight &&
                                lay.btn[1] <= lay.thRight + 24 &&
                                lay.btn[1] <= lay.row[1] &&
                                lay.btn[2] >= lay.row[2] &&
                                lay.btn[3] <= lay.row[3],
                            JSON.stringify(lay),
                        );
                    } else {
                        check(
                            "card: EDIT is at the bottom right (left of the 48px switch), level with the price, inside the card",
                            lay.btn[1] <= lay.row[1] &&
                                lay.row[1] - lay.btn[1] <= 24 + 56 &&
                                lay.btn[3] <= lay.row[3] &&
                                lay.row[3] - lay.btn[3] <= 24 &&
                                Math.abs(lay.btnMid - lay.priceMid) <= 24,
                            JSON.stringify(lay),
                        );
                    }

                    // ECA-34 AC2 / AC10: price 0 is refused on an edit too (no PATCH), and the server refuses it.
                    const patchesBeforeZero = patches().length;
                    const priceBeforeZero = (await apiOne(productE._id)).price;
                    await openEdit(nameN);
                    await fillForm(nameN, descN, "0");
                    await submitForm();
                    f = await formFacts();
                    check(
                        'edit to price 0: the form shows "Price must be more than 0.", stays open, sends no PATCH',
                        f.errs.length === 1 &&
                            f.errs[0] === "Price must be more than 0." &&
                            f.invalid.join() === "product-price" &&
                            patches().length === patchesBeforeZero,
                        JSON.stringify({
                            errs: f.errs,
                            invalid: f.invalid,
                            patches: patches().length - patchesBeforeZero,
                        }),
                    );
                    await closeWith("esc");
                    const zeroEdit = await call(
                        "PATCH",
                        `/products/${productE._id}/update`,
                        admin.token,
                        {
                            name: nameN,
                            description: descN,
                            price: 0,
                        },
                    );
                    const zeroEditBody = await json(zeroEdit);
                    now = await apiOne(productE._id);
                    check(
                        'API: PATCH /products/<id>/update with price 0 is 400 { error: "Price must be more than 0." } and the price is unchanged',
                        zeroEdit.status === 400 &&
                            zeroEditBody?.error === "Price must be more than 0." &&
                            now.price === priceBeforeZero,
                        `${zeroEdit.status} ${JSON.stringify(zeroEditBody)}; price ${now.price}`,
                    );
                    check(
                        "no console errors through the add and edit flow",
                        page.consoleErrors.length === errorsBefore,
                        page.consoleErrors.slice(errorsBefore, errorsBefore + 3).join(" | ") ||
                            "none",
                    );

                    // ECA-17: the row switch deactivates and activates a product; the catalog follows.
                    const PRIMARY = { light: "#345c36", dark: "#8cc04a" }[theme];
                    const name17 = a.product.name;
                    const errors17 = page.consoleErrors.length;
                    const toggleReqs = () =>
                        net.requests.filter(
                            (r) =>
                                r.method === "PATCH" &&
                                /\/products\/[^/]+\/(archive|activate)$/.test(r.url),
                        );
                    const toggleResps = () =>
                        net.responses.filter(
                            (r) =>
                                r.type !== "Preflight" &&
                                /\/products\/[^/]+\/(archive|activate)$/.test(r.url),
                        );
                    const switchFacts = (name) =>
                        page.run(`(() => {
                            const row = ${rowFor(name)};
                            if (!row) return null;
                            const sw = row.querySelector("[role=switch]");
                            const edit = row.querySelector(".cm-admin-edit");
                            const track = sw.querySelector(".cm-switch-track");
                            const knob = sw.querySelector(".cm-switch-knob");
                            const rr = row.getBoundingClientRect();
                            const s = sw.getBoundingClientRect();
                            const e = edit.getBoundingClientRect();
                            const p = row.querySelector(".cm-admin-price").getBoundingClientRect();
                            const t = track.getBoundingClientRect();
                            const k = knob.getBoundingClientRect();
                            const th = [...document.querySelectorAll(".cm-admin-table thead th")].find((x) => x.textContent.trim().toUpperCase() === "ACTIONS");
                            return {
                                tag: sw.tagName, type: sw.getAttribute("type"), role: sw.getAttribute("role"),
                                checked: sw.getAttribute("aria-checked"), label: sw.getAttribute("aria-label"),
                                disabled: sw.getAttribute("aria-disabled"),
                                chip: row.querySelector(".cm-chip").textContent.trim(),
                                w: Math.round(s.width), h: Math.round(s.height),
                                trackW: Math.round(t.width), trackH: Math.round(t.height),
                                trackBg: getComputedStyle(track).backgroundColor,
                                knobBg: getComputedStyle(knob).backgroundColor,
                                knobLeft: Math.round(k.left - t.left),
                                sw: [s.left, s.right, s.top, s.bottom].map(Math.round),
                                editRight: Math.round(e.right),
                                row: [rr.left, rr.right, rr.top, rr.bottom].map(Math.round),
                                swMid: Math.round(s.top + s.height / 2),
                                editMid: Math.round(e.top + e.height / 2),
                                priceMid: Math.round(p.top + p.height / 2),
                                thRight: th && getComputedStyle(th).display !== "none" ? Math.round(th.getBoundingClientRect().right) : null,
                                scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                            };
                        })()`);
                    const waitChip = async (name, chip) => {
                        await page.until(
                            `(${rowFor(name)})?.querySelector(".cm-chip").textContent.trim() === ${q(chip)}`,
                            `the ${name} row to show ${chip}`,
                            10000,
                        );
                        await sleep(450);
                    };
                    const clickSwitch = (name) =>
                        page.run(`(${rowFor(name)}).querySelector("[role=switch]").click()`);
                    // ECA-34: turning a product off opens the reason dialog; its TURN OFF sends the PATCH.
                    const confirmTurnOff = async () => {
                        await page.waitFor(".cm-confirm[role=dialog]", 10000);
                        await page.run(
                            `document.querySelector(".cm-confirm .btn-primary").click()`,
                        );
                    };
                    const KEYS = {
                        Tab: { key: "Tab", code: "Tab", vk: 9 },
                        Space: { key: " ", code: "Space", vk: 32, text: " " },
                        Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
                    };
                    const press = async (k) => {
                        const m = KEYS[k];
                        await page.send("Input.dispatchKeyEvent", {
                            type: m.text ? "keyDown" : "rawKeyDown",
                            key: m.key,
                            code: m.code,
                            windowsVirtualKeyCode: m.vk,
                            ...(m.text ? { text: m.text } : {}),
                        });
                        await page.send("Input.dispatchKeyEvent", {
                            type: "keyUp",
                            key: m.key,
                            code: m.code,
                            windowsVirtualKeyCode: m.vk,
                        });
                    };
                    const catalogNames = async () => {
                        await page.navigate(at("/"));
                        await page.waitFor("main .cm-product-grid .cm-product-name", 15000);
                        await settle(page);
                        return page.run(
                            `[...document.querySelectorAll("main .cm-product-grid .cm-product-name")].map((el) => el.textContent.trim())`,
                        );
                    };
                    const activeApi = async () => {
                        const res = await call("GET", "/products/active");
                        return { status: res.status, list: await json(res) };
                    };

                    await open("/dashboard", ".cm-admin-table");
                    await page.waitFor(".cm-admin-table tbody tr", 15000);
                    await page.run(`window.__eca17 = "same document"`);
                    const reqs0 = toggleReqs().length;
                    const lists0 = listCalls();

                    // AC5: the switch on an active row.
                    let sf = await switchFacts(name17);
                    check(
                        `row switch: a <button type=button role=switch aria-checked=true> named "Deactivate ${name17}", chip Active`,
                        sf.tag === "BUTTON" &&
                            sf.type === "button" &&
                            sf.role === "switch" &&
                            sf.checked === "true" &&
                            sf.label === `Deactivate ${name17}` &&
                            sf.chip === "Active",
                        JSON.stringify({
                            role: sf.role,
                            checked: sf.checked,
                            label: sf.label,
                            chip: sf.chip,
                        }),
                    );
                    check(
                        "switch hit area is at least 44x44; the track is 48x28; no sideways scroll",
                        sf.w >= 44 &&
                            sf.h >= 44 &&
                            sf.trackW === 48 &&
                            sf.trackH === 28 &&
                            sf.scroll <= 0,
                        `hit ${sf.w}x${sf.h}, track ${sf.trackW}x${sf.trackH}, scroll ${sf.scroll}`,
                    );
                    check(
                        `switch on: track is --primary ${PRIMARY}, knob is --surface ${want.surface} at the right end`,
                        sf.trackBg === rgb(PRIMARY) &&
                            sf.knobBg === rgb(want.surface) &&
                            sf.knobLeft === 24,
                        `${sf.trackBg}, ${sf.knobBg}, knob at ${sf.knobLeft}`,
                    );
                    if (width >= 768) {
                        check(
                            "1440: the switch is in the ACTIONS column, right of EDIT on the same line, inside the row",
                            sf.thRight !== null &&
                                sf.sw[0] >= sf.editRight - 1 &&
                                Math.abs(sf.swMid - sf.editMid) <= 4 &&
                                sf.sw[1] <= sf.thRight + 24 &&
                                sf.sw[1] <= sf.row[1] &&
                                sf.sw[2] >= sf.row[2] &&
                                sf.sw[3] <= sf.row[3],
                            JSON.stringify({
                                sw: sf.sw,
                                editRight: sf.editRight,
                                thRight: sf.thRight,
                                row: sf.row,
                            }),
                        );
                    } else {
                        check(
                            "390: the switch is inside the card, right of EDIT, bottom right and level with the price",
                            sf.sw[0] >= sf.editRight - 1 &&
                                sf.sw[1] <= sf.row[1] &&
                                sf.row[1] - sf.sw[1] <= 24 &&
                                sf.sw[3] <= sf.row[3] &&
                                sf.row[3] - sf.sw[3] <= 24 &&
                                Math.abs(sf.swMid - sf.priceMid) <= 24,
                            JSON.stringify({
                                sw: sf.sw,
                                editRight: sf.editRight,
                                row: sf.row,
                                swMid: sf.swMid,
                                priceMid: sf.priceMid,
                            }),
                        );
                    }

                    // AC5: the keyboard reaches the switch after EDIT and the focus rim shows.
                    await page.run(`(${rowFor(name17)}).querySelector(".cm-admin-edit").focus()`);
                    await press("Tab");
                    await sleep(150);
                    const focus17 = await page.run(`(() => {
                        const el = document.activeElement;
                        return {
                            label: el?.getAttribute("aria-label") ?? null,
                            role: el?.getAttribute("role") ?? null,
                            shadow: getComputedStyle(el).boxShadow,
                            visible: el.matches(":focus-visible"),
                        };
                    })()`);
                    check(
                        "Tab from EDIT lands on the switch, :focus-visible matches and the paper-cut rim (--primary box-shadow) shows",
                        focus17.label === `Deactivate ${name17}` &&
                            focus17.role === "switch" &&
                            focus17.visible &&
                            focus17.shadow !== "none" &&
                            focus17.shadow.includes(rgb(PRIMARY)),
                        JSON.stringify(focus17),
                    );
                    await page.run(`document.activeElement.blur()`);

                    // Baseline: the catalog API has the product.
                    const before17 = await activeApi();
                    check(
                        "before: GET /products/active is 200 and lists the product",
                        before17.status === 200 &&
                            before17.list.some((x) => x._id === a.product._id),
                        `${before17.status}, ${before17.list.length} products`,
                    );

                    // AC1/AC6: deactivate with a real click.
                    await clickSwitch(name17);
                    await page.waitFor(".cm-confirm[role=dialog]", 10000);
                    const asked = {
                        title: await page.run(
                            `document.querySelector(".cm-confirm h2").textContent.trim()`,
                        ),
                        sent: toggleReqs().length - reqs0,
                    };
                    check(
                        "deactivate: the click opens the Turn off dialog first and sends no PATCH yet",
                        asked.title.toUpperCase() === `TURN OFF ${name17}?`.toUpperCase() &&
                            asked.sent === 0,
                        JSON.stringify(asked),
                    );
                    await confirmTurnOff();
                    await waitChip(name17, "Inactive");
                    const off = await switchFacts(name17);
                    const offResp = toggleResps().slice(-1)[0];
                    check(
                        "deactivate: one browser PATCH /products/<id>/archive answered 200",
                        toggleReqs().length === reqs0 + 1 &&
                            toggleReqs().slice(-1)[0].url ===
                                `${base}/products/${a.product._id}/archive` &&
                            offResp?.status === 200,
                        `${toggleReqs().length - reqs0} PATCH, ${toggleReqs().slice(-1)[0]?.url.replace(base, "")} -> ${offResp?.status}`,
                    );
                    const sameOff = await page.run(`window.__eca17 === "same document"`);
                    check(
                        `chip Inactive, switch aria-checked=false named "Activate ${name17}", no reload, no second GET /products/all`,
                        off.chip === "Inactive" &&
                            off.checked === "false" &&
                            off.label === `Activate ${name17}` &&
                            sameOff &&
                            listCalls() === lists0,
                        JSON.stringify({
                            chip: off.chip,
                            checked: off.checked,
                            label: off.label,
                            sameOff,
                            listCalls: listCalls() - lists0,
                        }),
                    );
                    check(
                        `switch off: track is --border ${want.border}, knob --surface at the left end; chip is the outlined Inactive chip`,
                        off.trackBg === rgb(want.border) &&
                            off.knobBg === rgb(want.surface) &&
                            off.knobLeft === 4 &&
                            off.w >= 44 &&
                            off.h >= 44,
                        `${off.trackBg}, ${off.knobBg}, knob at ${off.knobLeft}`,
                    );
                    const hidden17 = await page.run(`(() => {
                        const el = document.querySelector(".cm-saved");
                        return el ? { text: el.textContent.trim(), role: el.getAttribute("role") } : null;
                    })()`);
                    check(
                        "the green banner under the title says the product is hidden from the shop (TODO(ECA-17): Kenneth confirms the wording)",
                        hidden17?.text ===
                            `${name17} is hidden from the shop. Turn it back on any time.` &&
                            hidden17.role === "status",
                        JSON.stringify(hidden17),
                    );
                    screenshots.push(
                        await shot(`admin-deactivated-${theme}-${width}`, { full: true }),
                    );

                    // AC1/AC2: the API agrees and the catalog no longer has it.
                    const allOff = (
                        await json(await call("GET", "/products/all", admin.token))
                    ).find((x) => x._id === a.product._id);
                    const activeOff = await activeApi();
                    const activeOffGuest = await (async () => {
                        const res = await fetch(`${base}/products/active`);
                        return { status: res.status, list: await res.json() };
                    })();
                    check(
                        "API: /products/all says isActive false; GET /products/active is 200 without the product (admin token and no token)",
                        allOff?.isActive === false &&
                            activeOff.status === 200 &&
                            !activeOff.list.some((x) => x._id === a.product._id) &&
                            activeOffGuest.status === 200 &&
                            !activeOffGuest.list.some((x) => x._id === a.product._id),
                        `isActive ${allOff?.isActive}; active ${activeOff.status}/${activeOff.list.length}, guest ${activeOffGuest.status}/${activeOffGuest.list.length}`,
                    );
                    const shopOff = await catalogNames();
                    check(
                        "browser: / (catalog) does not list the product",
                        !shopOff.includes(name17) && shopOff.includes(b.product.name),
                        `${shopOff.length} cards`,
                    );

                    // AC3/AC6: activate again with a real click (the page reloaded on navigate, so state comes from the server).
                    await open("/dashboard", ".cm-admin-table");
                    await page.waitFor(".cm-admin-table tbody tr", 15000);
                    await page.run(`window.__eca17 = "same document"`);
                    const reqs1 = toggleReqs().length;
                    const lists1 = listCalls();
                    const reloaded = await switchFacts(name17);
                    check(
                        "after a reload the row is still Inactive with the switch off (the server kept it)",
                        reloaded.chip === "Inactive" &&
                            reloaded.checked === "false" &&
                            reloaded.label === `Activate ${name17}`,
                        JSON.stringify({ chip: reloaded.chip, checked: reloaded.checked }),
                    );
                    await clickSwitch(name17);
                    await waitChip(name17, "Active");
                    const on = await switchFacts(name17);
                    const onResp = toggleResps().slice(-1)[0];
                    check(
                        "activate: one browser PATCH /products/<id>/activate answered 200",
                        toggleReqs().length === reqs1 + 1 &&
                            toggleReqs().slice(-1)[0].url ===
                                `${base}/products/${a.product._id}/activate` &&
                            onResp?.status === 200,
                        `${toggleReqs().length - reqs1} PATCH, ${toggleReqs().slice(-1)[0]?.url.replace(base, "")} -> ${onResp?.status}`,
                    );
                    const banner1 = await page.run(`!!document.querySelector(".cm-saved")`);
                    check(
                        `chip Active, switch aria-checked=true named "Deactivate ${name17}", track --primary, no reload, no second GET /products/all, no banner`,
                        on.chip === "Active" &&
                            on.checked === "true" &&
                            on.label === `Deactivate ${name17}` &&
                            on.trackBg === rgb(PRIMARY) &&
                            (await page.run(`window.__eca17 === "same document"`)) &&
                            listCalls() === lists1 &&
                            !banner1,
                        JSON.stringify({
                            chip: on.chip,
                            checked: on.checked,
                            listCalls: listCalls() - lists1,
                            banner: banner1,
                        }),
                    );
                    const activeOn = await activeApi();
                    const back = activeOn.list.find((x) => x._id === a.product._id);
                    const allOn = (
                        await json(await call("GET", "/products/all", admin.token))
                    ).find((x) => x._id === a.product._id);
                    check(
                        "API: GET /products/active has the product again with the same name, description and price; /products/all says isActive true",
                        activeOn.status === 200 &&
                            back?.name === a.product.name &&
                            back?.description === a.product.description &&
                            back?.price === a.product.price &&
                            allOn?.isActive === true,
                        `active ${activeOn.status}, price ${back?.price}, isActive ${allOn?.isActive}`,
                    );

                    // AC5: Space and Enter work on the focused switch (native button).
                    await page.run(`(${rowFor(name17)}).querySelector("[role=switch]").focus()`);
                    const reqs2 = toggleReqs().length;
                    await press("Space");
                    await confirmTurnOff();
                    await waitChip(name17, "Inactive");
                    await page.run(`(${rowFor(name17)}).querySelector("[role=switch]").focus()`);
                    await press("Enter");
                    await waitChip(name17, "Active");
                    const keyed = toggleReqs().slice(reqs2);
                    check(
                        "keyboard: Space on the focused switch opens the dialog and TURN OFF deactivates (PATCH /archive), Enter activates (PATCH /activate)",
                        keyed.length === 2 &&
                            keyed[0].url.endsWith(`/${a.product._id}/archive`) &&
                            keyed[1].url.endsWith(`/${a.product._id}/activate`),
                        keyed.map((r) => r.url.split("/").slice(-1)[0]).join(" then "),
                    );
                    const shopOn = await catalogNames();
                    check(
                        "browser: / (catalog) lists the product again",
                        shopOn.includes(name17),
                        `${shopOn.length} cards`,
                    );

                    // AC6: a 403 from the toggle (token swapped to the shopper's) sends the user to / and changes nothing.
                    await open("/dashboard", ".cm-admin-table");
                    await page.waitFor(".cm-admin-table tbody tr", 15000);
                    const reqs3 = toggleReqs().length;
                    await page.run(`localStorage.setItem("token", ${q(shopper.token)})`);
                    await clickSwitch(name17);
                    await confirmTurnOff();
                    await page
                        .until(
                            `location.pathname === "/" && !document.querySelector(".cm-admin")`,
                            "the 403 to send the user to /",
                            10000,
                        )
                        .catch(() => {});
                    await sleep(300);
                    const denied17 = toggleResps().slice(reqs3).slice(-1)[0];
                    const stayed = await json(await call("GET", `/products/${a.product._id}`));
                    check(
                        "403 on the switch: the server answers 403, the user lands on /, the product is unchanged",
                        toggleReqs().length === reqs3 + 1 &&
                            denied17?.status === 403 &&
                            (await page.run(`location.pathname`)) === "/" &&
                            stayed.isActive === true,
                        `${denied17?.status ?? "no call seen"}, isActive ${stayed.isActive}`,
                    );
                    await page.run(`localStorage.setItem("token", ${q(admin.token)})`);
                    check(
                        "no console errors through the switch flow",
                        page.consoleErrors.length === errors17,
                        page.consoleErrors.slice(errors17, errors17 + 3).join(" | ") || "none",
                    );
                }

                // AC3: a shopper on /admin lands on the shop; the server says 403.
                await page.navigate(BASE);
                await page.run(
                    `localStorage.clear(); localStorage.setItem("theme", "light"); localStorage.setItem("token", ${q(shopper.token)})`,
                );
                await open("/admin", ".cm-hero");
                const landed = await page.run(`({
                    path: location.pathname,
                    h1: document.querySelector("main h1")?.textContent.trim(),
                    table: !!document.querySelector(".cm-admin-table"),
                    nav: [...document.querySelectorAll(".cm-nav .navbar-nav > *")].map((el) => el.textContent.trim()),
                })`);
                checks.push({
                    check: "seed shopper opening /admin lands on / (catalog h1 MATCHA), no table, no Dashboard link",
                    ok:
                        landed.path === "/" &&
                        landed.h1 === "MATCHA" &&
                        !landed.table &&
                        !landed.nav.includes("Dashboard"),
                    detail: JSON.stringify(landed),
                });
                screenshots.push(await shot(`admin-shopper-${width}`));

                // AC6: a 403 from the page's own call sends the user to the catalog.
                await page.navigate(BASE);
                await page.run(
                    `localStorage.clear(); localStorage.setItem("theme", "light"); localStorage.setItem("token", ${q(admin.token)})`,
                );
                await open("/dashboard", ".cm-admin-table");
                const clickNav = (text) =>
                    page.run(
                        `[...document.querySelectorAll(".cm-nav .nav-link")].find((el) => el.textContent.trim() === ${q(text)}).click()`,
                    );
                await clickNav("Shop");
                await page.until(`location.pathname === "/"`, "Shop to reach /", 8000);
                await page.waitFor(".cm-hero", 15000);
                await page.run(`localStorage.setItem("token", ${q(shopper.token)})`);
                const seen403 = net.responses.length;
                // The admin's Dashboard is a menu now: pick Products (a click on the link works at any width).
                await page.run(
                    `[...document.querySelectorAll(".cm-dash-link")].find((el) => el.textContent.trim() === "Products").click()`,
                );
                await page
                    .until(
                        `location.pathname === "/" && !document.querySelector(".cm-admin")`,
                        "the 403 to send the user to /",
                        10000,
                    )
                    .catch(() => {});
                await page.waitFor(".cm-hero", 15000);
                await settle(page);
                const denied = net.responses
                    .slice(seen403)
                    .find((r) => r.url === `${base}/products/all` && r.type !== "Preflight");
                const after = await page.run(`({
                    path: location.pathname,
                    h1: document.querySelector("main h1")?.textContent.trim(),
                    table: !!document.querySelector(".cm-admin-table"),
                    alert: !!document.querySelector("main [role=alert]"),
                })`);
                checks.push({
                    check: "admin page's own GET /products/all answered 403 (token swapped to the shopper's), the user is on / with the catalog h1, no table, no error text",
                    ok:
                        denied?.status === 403 &&
                        after.path === "/" &&
                        after.h1 === "MATCHA" &&
                        !after.table &&
                        !after.alert,
                    detail: `browser ${denied?.status ?? "no call seen"}; ${JSON.stringify(after)}`,
                });
                screenshots.push(await shot(`admin-403-${width}`));

                return { width, ok: checks.every((x) => x.ok), checks, screenshots };
            } finally {
                // Cleanup: the test products leave the shop (archived); the rest of the DB is untouched.
                for (const product of made) {
                    if (product?._id)
                        await call("PATCH", `/products/${product._id}/archive`, admin.token);
                }
                net.close();
                await page.run(`localStorage.clear()`).catch(() => {});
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
            check("footer carries the tagline", footer.includes(FOOTER), footer.trim());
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
        about: "Register page against the local server: six labelled fields (Confirm password is browser-only), blocked 10-char mobile and 7-char password (no request sent), bad email -> 400 shown from the server, new random user -> 201 -> /login with the notice `Account created. Log in to continue.`, then that login works; layout checks; light and dark.",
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
            // The browser-only sixth field copies the password unless the step sets it.
            const fillAll = async (u) => {
                for (const [name, value] of Object.entries({ passwordConfirm: u.password, ...u }))
                    await fill(name, value);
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

                    // AC1: six fields with labels (five go to the server), read from the DOM.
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
                        "six inputs with the right labels",
                        JSON.stringify(form.labels) ===
                            JSON.stringify([
                                "First name",
                                "Last name",
                                "Email",
                                "Mobile number",
                                "Password",
                                "Confirm password",
                            ]),
                        JSON.stringify(form.labels),
                    );
                    check(
                        "input types",
                        JSON.stringify(form.types) ===
                            JSON.stringify([
                                "text",
                                "text",
                                "email",
                                "tel",
                                "password",
                                "password",
                            ]),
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
                    await fillAll({ ...good, passwordConfirm: `${good.password}x` });
                    await submit();
                    check(
                        "mismatched confirm password shows the message",
                        (await text("#register-passwordConfirm-error")) ===
                            "Passwords don't match.",
                        await text("#register-passwordConfirm-error"),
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
                        notice: document.querySelector("[role=status]")?.textContent.trim() ?? null,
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
                        "notice reads exactly: Account created. Log in to continue.",
                        after.notice === "Account created. Log in to continue.",
                        String(after.notice),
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
    dashboard: {
        about: "Admin /dashboard (ECA-34) against the local server. Guards: the admin opens /dashboard (h1 Products) and /admin ends on /dashboard, a guest ends on /login, the seed shopper on / with no Dashboard link and GET /users/all answers 401 (no token) and 403 (shopper). Menu: at 1440 the nav item DASHBOARD with a caret opens a small menu (Products, Orders, Users; 44px rows, the current view marked), Esc closes it and returns the focus, a click outside closes it, picking a view goes to /dashboard?view=orders|users and closes it; at 390 the drawer lists DASHBOARD with Products, Orders, Users nested under it and a tap on Users closes it; no tabs on the page. Products: h1 PRODUCTS, table headers centred (and price and status cells at 1440), a price of 0 in ADD PRODUCT shows Price must be more than 0. and sends no POST. Turn off: the switch opens a dialog (Turn off <name>?, Out of stock chosen, Discontinued, Cancel, Turn off) that sends nothing until TURN OFF; Cancel and Esc leave the product on with the focus back on the switch; Discontinued sends { reason: discontinued } and the API, the product page tag and a shopper's cart row (CHECK OUT held) agree; the default sends out_of_stock; the API refuses another reason with 400. Orders: two fresh shoppers place orders through the API; /dashboard?view=orders groups them by e-mail, newest first, with date (14 Dec 2026), <name> × <n> lines and TOTAL equal to GET /orders/all-orders. Users: rows equal GET /users/all (ADMIN chip or SHOPPER + MAKE ADMIN, no password anywhere); MAKE ADMIN asks first (the dialog names the user), Cancel sends nothing, confirm with the PATCH held disables the buttons and a second click sends nothing, then one PATCH /users/<id>/set-as-admin (200), the chip turns ADMIN, the API says isAdmin true and the new admin reaches /dashboard; light and dark.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (value) => JSON.stringify(value);
            const json = (res) => res.json();
            const phone = width < 768;
            const mark = randomBytes(3).toString("hex");
            const JSON_HEADERS = { "Content-Type": "application/json" };
            const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
            const dateOf = new Intl.DateTimeFormat("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: "UTC",
            });
            const call = (method, path, token, body) =>
                fetch(`${base}${path}`, {
                    method,
                    headers: {
                        ...JSON_HEADERS,
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: body === undefined ? undefined : JSON.stringify(body),
                });
            const loginToken = async (credentials) => {
                const res = await call("POST", "/users/login", undefined, credentials);
                return { status: res.status, token: (await res.json()).access };
            };
            const admin = await loginToken(seedLogin("admin"));
            const seedShopper = await loginToken(seedLogin("shopper"));
            const made = [];
            const make = async (letter, price) => {
                const res = await call("POST", "/products", admin.token, {
                    name: `ECA-34 ${letter} ${width} ${mark}`,
                    description: `ECA-34 description ${letter} ${mark}`,
                    price,
                });
                const product = await res.json();
                made.push(product);
                return product;
            };
            const register = async (label) => {
                const credentials = {
                    email: `verify-dash-${label}-${width}-${mark}@example.com`,
                    password: randomBytes(6).toString("hex"),
                };
                const res = await call("POST", "/users/register", undefined, {
                    firstName: "Verify",
                    lastName: `Dash ${label} ${mark}`,
                    mobileNo: "09123456789",
                    ...credentials,
                });
                const { token } = await loginToken(credentials);
                return { status: res.status, token, ...credentials };
            };
            // One order: add the lines, check out once, empty the cart (the server does not).
            const order = async (token, lines) => {
                for (const [product, quantity] of lines) {
                    await call("POST", "/cart/add-to-cart", token, {
                        productId: product._id,
                        quantity,
                        subtotal: Math.round(quantity * product.price * 100) / 100,
                    });
                }
                const res = await call("POST", "/orders/checkout", token);
                await call("PUT", "/cart/clear-cart", token);
                return res.status;
            };
            const open = async (path, ready) => {
                await page.navigate(at(path));
                await page.waitFor(ready, 15000);
                await settle(page);
            };
            const sessionAs = async (theme, token) => {
                await page.navigate(BASE);
                await page.run(
                    `localStorage.clear(); localStorage.setItem("theme", ${q(theme)});` +
                        (token ? ` localStorage.setItem("token", ${q(token)})` : ""),
                );
            };
            const where = () => page.run(`location.pathname + location.search`);
            const text = (selector) =>
                page.run(`document.querySelector(${q(selector)})?.textContent.trim() ?? null`);
            const tap = async (x, y) => {
                await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                for (const type of ["mousePressed", "mouseReleased"]) {
                    await page.send("Input.dispatchMouseEvent", {
                        type,
                        x,
                        y,
                        button: "left",
                        clickCount: 1,
                    });
                }
                await sleep(150);
            };
            const rowFor = (name) =>
                `[...document.querySelectorAll(".cm-admin-table tbody tr")].find((r) => r.querySelector(".cm-admin-name").textContent.trim() === ${q(name)})`;
            const archives = () =>
                net.requests.filter(
                    (r) => r.method === "PATCH" && /\/products\/[^/]+\/archive$/.test(r.url),
                );
            const promotions = () =>
                net.requests.filter(
                    (r) => r.method === "PATCH" && /\/users\/[^/]+\/set-as-admin$/.test(r.url),
                );
            const dialog = () =>
                page.run(`(() => {
                    const d = document.querySelector(".cm-confirm[role=dialog]");
                    if (!d) return null;
                    const hit = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
                    return {
                        title: d.querySelector("h2").textContent.trim(),
                        text: d.querySelector(".cm-confirm-text")?.textContent.trim() ?? null,
                        modal: d.getAttribute("aria-modal"),
                        labelled: document.getElementById(d.getAttribute("aria-labelledby"))?.textContent.trim() ?? null,
                        radios: [...d.querySelectorAll(".cm-reason")].map((l) => [l.textContent.trim(), l.querySelector("input").checked]),
                        buttons: [...d.querySelectorAll(".cm-modal-actions button")].map((b) => [b.textContent.trim(), b.disabled]),
                        hits: [...d.querySelectorAll(".cm-reason, .cm-modal-actions button")].map(hit),
                        focus: document.activeElement?.matches(".cm-reason input") ? "radio" : document.activeElement?.textContent.trim(),
                        scrim: getComputedStyle(document.querySelector(".cm-modal-scrim")).backgroundColor,
                        overflow: getComputedStyle(document.body).overflow,
                        surface: getComputedStyle(d).backgroundColor,
                        scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    };
                })()`);
            const waitDialog = () => page.waitFor(".cm-confirm[role=dialog]", 8000);
            const waitNoDialog = () =>
                page.until(
                    `!document.querySelector(".cm-confirm[role=dialog]")`,
                    "dialog to close",
                    8000,
                );
            const pressEsc = () =>
                page.run(
                    `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`,
                );
            const noTabs = () =>
                page.run(
                    `!document.querySelector("main [role=tablist], main .nav-tabs, main .nav-pills")`,
                );
            const TOKENS = {
                light: { surface: "#fbf9f4" },
                dark: { surface: "#326e43" },
            };
            const rgb = (hex) =>
                `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
            const errorsBefore = page.consoleErrors.length;

            try {
                // ---- Data: products, shoppers and orders through the API (the browser only reads and clicks).
                const A = await make("A", 12.5);
                const B = await make("B", 7);
                const X = await make("X", 11);
                const Y = await make("Y", 9);
                const Z = await make("Z", 5);
                const s1 = await register("s1");
                const s2 = await register("s2");
                const s3 = await register("s3");
                const s0 = await register("s0");
                checks.push({
                    check: "API: five products (201) and four fresh shoppers (201) made",
                    ok:
                        [A, B, X, Y, Z].every((p) => p._id) &&
                        [s0, s1, s2, s3].every((s) => s.status === 201 && s.token),
                    detail: `${[s0, s1, s2, s3].map((s) => s.status).join("/")}`,
                });
                const codes = [
                    await order(s1.token, [
                        [A, 2],
                        [B, 1],
                    ]),
                    await order(s1.token, [[B, 3]]),
                    await order(s2.token, [[A, 1]]),
                ];
                checks.push({
                    check: "API: three orders placed by two fresh shoppers (checkout 201 each)",
                    ok: codes.every((c) => c === 201),
                    detail: codes.join("/"),
                });

                // ---- API facts behind the screens.
                const allOrdersRes = await call("GET", "/orders/all-orders", admin.token);
                const allOrders = (await json(allOrdersRes)).orders ?? [];
                checks.push({
                    check: "API: GET /orders/all-orders as admin is 200 and every order carries `user` (an object with email, firstName, lastName, or null)",
                    ok:
                        allOrdersRes.status === 200 &&
                        allOrders.length >= 3 &&
                        allOrders.every(
                            (o) =>
                                "user" in o &&
                                (o.user === null ||
                                    ["email", "firstName", "lastName"].every((k) => k in o.user)),
                        ),
                    detail: `${allOrdersRes.status}, ${allOrders.length} orders`,
                });
                const usersNoToken = await call("GET", "/users/all");
                const usersShopper = await call("GET", "/users/all", seedShopper.token);
                const usersAdmin = await call("GET", "/users/all", admin.token);
                const usersBody = await json(usersAdmin);
                checks.push({
                    check: "API: GET /users/all is 401 without a token, 403 for the seed shopper, 200 for the admin with no password anywhere",
                    ok:
                        usersNoToken.status === 401 &&
                        usersShopper.status === 403 &&
                        usersAdmin.status === 200 &&
                        Array.isArray(usersBody.users) &&
                        !JSON.stringify(usersBody).toLowerCase().includes("password"),
                    detail: `${usersNoToken.status}/${usersShopper.status}/${usersAdmin.status}`,
                });
                const ordersShopper = await call("GET", "/orders/all-orders", seedShopper.token);
                checks.push({
                    check: "API: GET /orders/all-orders is 403 for the seed shopper",
                    ok: ordersShopper.status === 403,
                    detail: `${ordersShopper.status}`,
                });
                const zero = await call("POST", "/products", admin.token, {
                    name: "n",
                    description: "d",
                    price: 0,
                });
                const zeroBody = await json(zero);
                checks.push({
                    check: 'API: POST /products with price 0 is 400 { error: "Price must be more than 0." }',
                    ok: zero.status === 400 && zeroBody.error === "Price must be more than 0.",
                    detail: `${zero.status} ${JSON.stringify(zeroBody)}`,
                });
                const badReason = await call("PATCH", `/products/${Z._id}/archive`, admin.token, {
                    reason: "nope",
                });
                const zStill = await json(await call("GET", `/products/${Z._id}`));
                checks.push({
                    check: "API: PATCH /products/<id>/archive with reason nope is 400 and the product stays active",
                    ok: badReason.status === 400 && zStill.isActive === true,
                    detail: `${badReason.status}, isActive ${zStill.isActive}`,
                });
                const okReason = await call("PATCH", `/products/${Z._id}/archive`, admin.token, {
                    reason: "discontinued",
                });
                const zOff = await json(await call("GET", `/products/${Z._id}`));
                const zOn = await call("PATCH", `/products/${Z._id}/activate`, admin.token);
                checks.push({
                    check: "API: archive with reason discontinued is 200 (isActive false, unavailableReason discontinued), activate is 200",
                    ok:
                        okReason.status === 200 &&
                        zOff.isActive === false &&
                        zOff.unavailableReason === "discontinued" &&
                        zOn.status === 200,
                    detail: `${okReason.status}, ${zOff.isActive} ${zOff.unavailableReason}, ${zOn.status}`,
                });

                // The shopper s0 holds Y in the cart; Y is turned off in the browser below.
                const s0Add = await call("POST", "/cart/add-to-cart", s0.token, {
                    productId: Y._id,
                    quantity: 1,
                    subtotal: Y.price,
                });
                checks.push({
                    check: "API: a fresh shopper put the product to be turned off (Y) in the cart (201)",
                    ok: s0Add.status === 201,
                    detail: `${s0Add.status}`,
                });

                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const snap = async (name, options) =>
                        screenshots.push(
                            await shot(`dashboard-${name}-${theme}-${width}`, options),
                        );
                    const want = TOKENS[theme];

                    // ---- Guards (AC1).
                    await sessionAs(theme, admin.token);
                    await open("/dashboard", ".cm-admin-table");
                    check(
                        "admin on /dashboard: h1 PRODUCTS, no tabs, one primary action (ADD PRODUCT)",
                        (await where()) === "/dashboard" &&
                            (await text("main h1")).toUpperCase() === "PRODUCTS" &&
                            (await noTabs()) &&
                            (await page.run(
                                `document.querySelectorAll("main .btn-primary").length`,
                            )) === 1,
                        `${await where()} ${await text("main h1")}`,
                    );
                    await open("/admin", ".cm-admin-table");
                    check(
                        "admin typing /admin ends on /dashboard",
                        (await where()) === "/dashboard",
                        await where(),
                    );
                    await sessionAs(theme);
                    await page.navigate(at("/dashboard"));
                    await page.waitFor("main form", 15000);
                    check(
                        "guest on /dashboard ends on /login",
                        (await where()) === "/login",
                        await where(),
                    );
                    await sessionAs(theme, seedShopper.token);
                    await open("/dashboard", ".cm-hero");
                    check(
                        "seed shopper on /dashboard ends on / (catalog), no Dashboard item in the nav",
                        (await where()) === "/" &&
                            !(await page.run(
                                `[...document.querySelectorAll(".cm-nav .navbar-nav > *")].some((el) => /dashboard/i.test(el.textContent))`,
                            )),
                        await where(),
                    );

                    // ---- Menu (AC8): dropdown at 1440, drawer list at 390.
                    await sessionAs(theme, admin.token);
                    await open("/dashboard", ".cm-admin-table");
                    const linkFacts = () =>
                        page.run(`[...document.querySelectorAll(".cm-dash-link")].map((a) => {
                            const r = a.getBoundingClientRect();
                            const cs = getComputedStyle(a);
                            return { text: a.textContent.trim(), href: a.getAttribute("href"), current: a.getAttribute("aria-current"), h: Math.round(r.height), shown: cs.display !== "none" && r.width > 0, upper: cs.textTransform };
                        })`);
                    if (!phone) {
                        const closed = await page.run(`(() => {
                            const b = document.querySelector(".cm-dash-button");
                            const r = b.getBoundingClientRect();
                            return { label: b.textContent.trim(), expanded: b.getAttribute("aria-expanded"), h: Math.round(r.height), popShown: getComputedStyle(document.querySelector("#dashboard-menu")).display !== "none", plain: getComputedStyle(document.querySelector(".cm-dash-label")).display };
                        })()`);
                        check(
                            "nav: DASHBOARD ▾ button (44px+), menu closed, the plain label hidden",
                            closed.label === "Dashboard▾" &&
                                closed.expanded === "false" &&
                                closed.h >= 44 &&
                                !closed.popShown &&
                                closed.plain === "none",
                            JSON.stringify(closed),
                        );
                        await page.run(
                            `document.querySelector(".cm-dash-button").focus(); document.querySelector(".cm-dash-button").click()`,
                        );
                        await sleep(200);
                        const links = await linkFacts();
                        check(
                            "the menu opens with Products, Orders, Users (44px+ rows, label type), Products current",
                            (await page.run(
                                `document.querySelector(".cm-dash-button").getAttribute("aria-expanded")`,
                            )) === "true" &&
                                links.map((l) => l.text).join() === "Products,Orders,Users" &&
                                links.every(
                                    (l) => l.shown && l.h >= 44 && l.upper === "uppercase",
                                ) &&
                                links.map((l) => l.current).join() === "page,,",
                            JSON.stringify(links),
                        );
                        await snap("menu");
                        await pressEsc();
                        await sleep(150);
                        check(
                            "Esc closes the menu and the focus is back on the DASHBOARD button",
                            (await page.run(
                                `document.querySelector(".cm-dash-button").getAttribute("aria-expanded")`,
                            )) === "false" &&
                                (await page.run(
                                    `document.activeElement.classList.contains("cm-dash-button")`,
                                )),
                        );
                        await page.run(`document.querySelector(".cm-dash-button").click()`);
                        await sleep(150);
                        await tap(4, 600);
                        check(
                            "a click outside closes the menu",
                            (await page.run(
                                `document.querySelector(".cm-dash-button").getAttribute("aria-expanded")`,
                            )) === "false",
                        );
                    } else {
                        await page.run(`document.querySelector(".navbar-toggler").click()`);
                        await page.waitFor("#main-nav.show", 5000);
                        await sleep(450);
                        const links = await linkFacts();
                        const label = await page.run(
                            `(() => { const l = document.querySelector(".cm-dash-label"); const r = l.getBoundingClientRect(); return { text: l.textContent.trim(), shown: getComputedStyle(l).display !== "none" && r.width > 0, buttonShown: getComputedStyle(document.querySelector(".cm-dash-button")).display !== "none" }; })()`,
                        );
                        check(
                            "drawer: DASHBOARD is a plain label with Products, Orders, Users always shown under it (44px+ rows), no toggle button",
                            label.text === "Dashboard" &&
                                label.shown &&
                                !label.buttonShown &&
                                links.map((l) => l.text).join() === "Products,Orders,Users" &&
                                links.every(
                                    (l) => l.shown && l.h >= 44 && l.upper === "uppercase",
                                ) &&
                                links.map((l) => l.current).join() === "page,,",
                            JSON.stringify({ label, links }),
                        );
                        await snap("drawer");
                        await page.run(
                            `[...document.querySelectorAll(".cm-dash-link")].find((a) => a.textContent.trim() === "Users").click()`,
                        );
                        await page.until(
                            `location.search === "?view=users"`,
                            "Users to open",
                            8000,
                        );
                        await page.until(
                            `!document.querySelector("#main-nav.show")`,
                            "the drawer to close",
                            8000,
                        );
                        check(
                            "a tap on Users goes to /dashboard?view=users and closes the drawer",
                            (await where()) === "/dashboard?view=users",
                            await where(),
                        );
                    }

                    // ---- Products view (AC8): centred headers; price error (AC2, AC11).
                    await open("/dashboard", ".cm-admin-table tbody tr");
                    if (!phone) {
                        const align = await page.run(`({
                            th: [...document.querySelectorAll(".cm-admin-table thead th")].map((th) => getComputedStyle(th).textAlign),
                            price: getComputedStyle(document.querySelector(".cm-admin-price")).textAlign,
                            status: getComputedStyle(document.querySelector(".cm-admin-status")).textAlign,
                            name: getComputedStyle(document.querySelector(".cm-admin-name")).textAlign,
                        })`);
                        check(
                            "table: every header is centred, price and status cells are centred, the name cell keeps its alignment",
                            align.th.length >= 4 &&
                                align.th.every((a) => a === "center") &&
                                align.price === "center" &&
                                align.status === "center" &&
                                align.name !== "center",
                            JSON.stringify(align),
                        );
                    }
                    await snap("products", { full: true });
                    const postsBefore = net.requests.filter(
                        (r) => r.method === "POST" && r.url === `${base}/products`,
                    ).length;
                    await page.run(
                        `(() => { const b = [...document.querySelectorAll("main .cm-admin-head button")].find((x) => /add product/i.test(x.textContent)); b.focus(); b.click(); })()`,
                    );
                    await page.waitFor("[role=dialog]", 5000);
                    await page.run(`(() => {
                        const set = (id, value) => { const el = document.querySelector(id); el.value = value; el.dispatchEvent(new Event("input", { bubbles: true })); };
                        set("#product-name", "ECA-34 price");
                        set("#product-description", "Price check.");
                        set("#product-price", "0");
                        document.querySelector("[role=dialog] button[type=submit]").click();
                    })()`);
                    await sleep(500);
                    const priceErr = await page.run(`({
                        errs: [...document.querySelectorAll("[role=dialog] .cm-field-error")].map((e) => e.textContent.trim()),
                        invalid: [...document.querySelectorAll("[role=dialog] [aria-invalid=true]")].map((e) => e.id),
                        color: getComputedStyle(document.querySelector("[role=dialog] .cm-field-error")).color,
                    })`);
                    check(
                        'ADD PRODUCT with price 0: "Price must be more than 0." under the price field, no POST /products',
                        priceErr.errs.join() === "Price must be more than 0." &&
                            priceErr.invalid.join() === "product-price" &&
                            net.requests.filter(
                                (r) => r.method === "POST" && r.url === `${base}/products`,
                            ).length === postsBefore,
                        JSON.stringify(priceErr),
                    );
                    await snap("price-error");
                    await pressEsc();
                    await waitNoDialog().catch(() => {});

                    // ---- Turn off (AC5, AC7): mutations once, in the light run; the dark run only looks at the dialog.
                    const clickSwitch = (name) =>
                        page.run(
                            `(() => { const s = (${rowFor(name)}).querySelector("[role=switch]"); s.focus(); s.click(); })()`,
                        );
                    const switchOn = (name) =>
                        page.run(
                            `(${rowFor(name)}).querySelector("[role=switch]").getAttribute("aria-checked")`,
                        );
                    const focusIsSwitch = (name) =>
                        page.run(
                            `document.activeElement === (${rowFor(name)}).querySelector("[role=switch]")`,
                        );
                    await open("/dashboard", ".cm-admin-table tbody tr");
                    // The dark run looks at Z (still on): X was turned off in the light run.
                    const dlgProduct = theme === "light" ? X : Z;
                    const sentBefore = archives().length;
                    await clickSwitch(dlgProduct.name);
                    await waitDialog();
                    await sleep(250);
                    const ask = await dialog();
                    check(
                        `turn off: the switch opens a modal "Turn off ${dlgProduct.name}?" with Out of stock chosen, Discontinued, Cancel, Turn off; focus inside, page locked`,
                        ask.title.toUpperCase() === `TURN OFF ${dlgProduct.name}?`.toUpperCase() &&
                            ask.modal === "true" &&
                            ask.labelled === ask.title &&
                            JSON.stringify(ask.radios) ===
                                JSON.stringify([
                                    ["Out of stock", true],
                                    ["Discontinued", false],
                                ]) &&
                            JSON.stringify(ask.buttons.map((b) => b[0].toUpperCase())) ===
                                JSON.stringify(["CANCEL", "TURN OFF"]) &&
                            ask.focus === "radio" &&
                            ask.overflow === "hidden" &&
                            ask.surface === rgb(want.surface) &&
                            ask.hits.every(([w, h]) => w >= 44 && h >= 44) &&
                            ask.scroll <= 0 &&
                            archives().length === sentBefore,
                        JSON.stringify(ask),
                    );
                    await snap("turn-off");
                    // Cancel and Esc: nothing sent, product stays on, focus back on the switch.
                    await page.run(`document.querySelector(".cm-confirm .btn-secondary").click()`);
                    await waitNoDialog();
                    await sleep(150);
                    check(
                        "Cancel closes the dialog: no PATCH, the switch is still on, the focus is back on it",
                        archives().length === sentBefore &&
                            (await switchOn(dlgProduct.name)) === "true" &&
                            (await focusIsSwitch(dlgProduct.name)),
                    );
                    await clickSwitch(dlgProduct.name);
                    await waitDialog();
                    await sleep(150);
                    await pressEsc();
                    await waitNoDialog();
                    await sleep(150);
                    check(
                        "Esc closes the dialog: no PATCH, the switch is still on, the focus is back on it",
                        archives().length === sentBefore &&
                            (await switchOn(dlgProduct.name)) === "true" &&
                            (await focusIsSwitch(dlgProduct.name)),
                    );

                    if (theme === "light") {
                        // Discontinued on X.
                        await clickSwitch(X.name);
                        await waitDialog();
                        await page.run(
                            `document.querySelectorAll(".cm-confirm .cm-reason input")[1].click()`,
                        );
                        await sleep(100);
                        await page.run(
                            `document.querySelector(".cm-confirm .btn-primary").click()`,
                        );
                        await waitNoDialog();
                        await page.until(
                            `(${rowFor(X.name)}).querySelector(".cm-chip").textContent.trim() === "Inactive"`,
                            "X to turn Inactive",
                            8000,
                        );
                        const sentX = archives().slice(sentBefore);
                        const xApi = await json(await call("GET", `/products/${X._id}`));
                        check(
                            "TURN OFF with Discontinued: one PATCH /archive with body { reason: discontinued }, chip Inactive, API isActive false and unavailableReason discontinued",
                            sentX.length === 1 &&
                                sentX[0].url.endsWith(`/products/${X._id}/archive`) &&
                                JSON.stringify(JSON.parse(sentX[0].postData)) ===
                                    '{"reason":"discontinued"}' &&
                                xApi.isActive === false &&
                                xApi.unavailableReason === "discontinued",
                            `${sentX.length} PATCH ${sentX[0]?.postData}; API ${xApi.isActive} ${xApi.unavailableReason}`,
                        );
                        // The tag is for guests and shoppers (an admin sees the page without it): look as a guest.
                        await sessionAs(theme);
                        await open(`/products/${X._id}`, "main h1");
                        check(
                            'the product page of X shows the tag "Discontinued"',
                            (await text("main .cm-tag")) === "Discontinued",
                            await text("main .cm-tag"),
                        );
                        // Default (Out of stock) on Y, which s0 holds in the cart.
                        await sessionAs(theme, admin.token);
                        await open("/dashboard", ".cm-admin-table tbody tr");
                        const sentY0 = archives().length;
                        await clickSwitch(Y.name);
                        await waitDialog();
                        await page.run(
                            `document.querySelector(".cm-confirm .btn-primary").click()`,
                        );
                        await waitNoDialog();
                        await page.until(
                            `(${rowFor(Y.name)}).querySelector(".cm-chip").textContent.trim() === "Inactive"`,
                            "Y to turn Inactive",
                            8000,
                        );
                        const sentY = archives().slice(sentY0);
                        const yApi = await json(await call("GET", `/products/${Y._id}`));
                        check(
                            "TURN OFF with the default: one PATCH /archive with body { reason: out_of_stock }, API isActive false and unavailableReason out_of_stock",
                            sentY.length === 1 &&
                                JSON.stringify(JSON.parse(sentY[0].postData)) ===
                                    '{"reason":"out_of_stock"}' &&
                                yApi.isActive === false &&
                                yApi.unavailableReason === "out_of_stock",
                            `${sentY.length} PATCH ${sentY[0]?.postData}; API ${yApi.isActive} ${yApi.unavailableReason}`,
                        );
                        await sessionAs(theme, s0.token);
                        await open(`/products/${Y._id}`, "main h1");
                        check(
                            'the product page of Y shows the tag "Out of stock"',
                            (await text("main .cm-tag")) === "Out of stock",
                            await text("main .cm-tag"),
                        );
                        // The shopper's cart shows it and holds CHECK OUT.
                        await sessionAs(theme, s0.token);
                        await open("/cart", ".cm-cart-checkout");
                        const cart = await page.run(`({
                            tag: document.querySelector("main .cm-tag")?.textContent.trim() ?? null,
                            held: document.querySelector(".cm-cart-checkout").disabled,
                            line: document.querySelector(".cm-cart-blocked")?.textContent.trim() ?? null,
                        })`);
                        check(
                            'the shopper\'s cart row shows the tag "Out of stock" and CHECK OUT is held with "Remove unavailable items to check out."',
                            cart.tag === "Out of stock" &&
                                cart.held === true &&
                                cart.line === "Remove unavailable items to check out.",
                            JSON.stringify(cart),
                        );
                        await snap("cart-tag", { full: true });
                        await sessionAs(theme, admin.token);
                    }

                    // ---- Orders (AC3): grouped by e-mail, newest first, equal to the API.
                    const freshOrders = (
                        await json(await call("GET", "/orders/all-orders", admin.token))
                    ).orders;
                    const products = await json(await call("GET", "/products/all", admin.token));
                    const nameOfProduct = new Map(products.map((p) => [p._id, p.name]));
                    const groups = new Map();
                    for (const o of freshOrders) {
                        const key = o.user?.email ?? "Unknown user";
                        if (!groups.has(key)) {
                            groups.set(key, {
                                email: key,
                                name: o.user ? `${o.user.firstName} ${o.user.lastName}`.trim() : "",
                                orders: [],
                                newest: 0,
                            });
                        }
                        const g = groups.get(key);
                        const when = new Date(o.orderedOn).getTime();
                        g.newest = Math.max(g.newest, when);
                        g.orders.push({
                            when,
                            date: dateOf.format(new Date(o.orderedOn)),
                            items: o.productsOrdered.map(
                                (i) =>
                                    `${nameOfProduct.get(i.productId) ?? "Couldn't load this item"} × ${i.quantity}`,
                            ),
                            total: usd.format(o.totalPrice),
                        });
                    }
                    const expected = [...groups.values()]
                        .sort((a, b) => b.newest - a.newest)
                        .map((g) => ({
                            email: g.email,
                            name: g.name,
                            orders: g.orders
                                .sort((a, b) => b.when - a.when)
                                .map(({ date, items, total }) => ({ date, items, total })),
                        }));
                    await open("/dashboard?view=orders", ".cm-order-group");
                    const shown =
                        await page.run(`[...document.querySelectorAll(".cm-order-group")].map((g) => ({
                        email: g.querySelector(".cm-order-email").textContent.trim(),
                        name: g.querySelector(".cm-order-name")?.textContent.trim() ?? "",
                        orders: [...g.querySelectorAll(".cm-order")].map((o) => ({
                            date: o.querySelector(".cm-order-date").textContent.trim(),
                            items: [...o.querySelectorAll("li")].map((li) => li.textContent.trim()),
                            total: o.querySelector(".cm-order-amount").textContent.trim(),
                        })),
                    }))`);
                    check(
                        "Orders: h1 ORDERS, one card per e-mail newest first, each order's date (14 Dec 2026 style), `<name> × <n>` lines and total equal GET /orders/all-orders",
                        (await text("main h1")).toUpperCase() === "ORDERS" &&
                            JSON.stringify(shown) === JSON.stringify(expected) &&
                            expected.length >= 2,
                        JSON.stringify(shown).slice(0, 400),
                    );
                    const mine = shown.filter((g) => g.email === s1.email || g.email === s2.email);
                    check(
                        "Orders: the two fresh shoppers show 2 orders and 1 order, the newest of them first",
                        mine.length === 2 &&
                            mine.find((g) => g.email === s1.email)?.orders.length === 2 &&
                            mine.find((g) => g.email === s2.email)?.orders.length === 1 &&
                            mine[0].email === s2.email,
                        JSON.stringify(mine.map((g) => [g.email, g.orders.length])),
                    );
                    const orderFacts = await page.run(`(() => {
                        const label = document.querySelector(".cm-order .label");
                        const card = document.querySelector(".cm-order-group");
                        return {
                            label: label.textContent.trim(),
                            labelCase: getComputedStyle(label).textTransform,
                            cardBg: getComputedStyle(card).backgroundColor,
                            tabs: !!document.querySelector("main [role=tablist]"),
                            table: !!document.querySelector("main table, main th"),
                            scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                        };
                    })()`);
                    check(
                        "Orders: headerless cards on the Surface colour, TOTAL label, no table, no tabs, no sideways scroll",
                        orderFacts.label === "Total" &&
                            orderFacts.labelCase === "uppercase" &&
                            orderFacts.cardBg === rgb(want.surface) &&
                            !orderFacts.tabs &&
                            !orderFacts.table &&
                            orderFacts.scroll <= 0,
                        JSON.stringify(orderFacts),
                    );
                    await snap("orders", { full: true });

                    // ---- Users (AC6): equal to the API, no password anywhere.
                    const apiUsers = (await json(await call("GET", "/users/all", admin.token)))
                        .users;
                    await open("/dashboard?view=users", ".cm-user");
                    const rows =
                        await page.run(`[...document.querySelectorAll(".cm-user")].map((r) => ({
                        name: r.querySelector("h2").textContent.trim(),
                        email: r.querySelector(".cm-user-email").textContent.trim(),
                        admin: !!r.querySelector(".cm-chip-admin"),
                        chip: r.querySelector(".cm-chip-admin")?.textContent.trim() ?? null,
                        shopper: r.querySelector(".cm-user-shopper")?.textContent.trim() ?? null,
                        button: r.querySelector(".cm-user-make")?.textContent.trim() ?? null,
                    }))`);
                    const wantRows = apiUsers.map((u) => ({
                        name: `${u.firstName} ${u.lastName}`.trim(),
                        email: u.email,
                        admin: u.isAdmin === true,
                        chip: u.isAdmin ? "Admin" : null,
                        shopper: u.isAdmin ? null : "Shopper",
                        button: u.isAdmin ? null : "Make admin",
                    }));
                    check(
                        "Users: h1 USERS and one row per GET /users/all user, in order: name, e-mail, ADMIN chip for admins, SHOPPER + MAKE ADMIN for the rest",
                        (await text("main h1")).toUpperCase() === "USERS" &&
                            JSON.stringify(rows) === JSON.stringify(wantRows) &&
                            rows.length >= 4,
                        `${rows.length} rows (API ${apiUsers.length})`,
                    );
                    const usersFacts = await page.run(`({
                        password: document.body.innerText.toLowerCase().includes("password"),
                        table: !!document.querySelector("main table, main th"),
                        tabs: !!document.querySelector("main [role=tablist]"),
                        hits: [...document.querySelectorAll(".cm-user-make")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
                        scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    })`);
                    check(
                        "Users: no password text on the page, headerless cards (no table), no tabs, MAKE ADMIN buttons 44px+, no sideways scroll",
                        !usersFacts.password &&
                            !usersFacts.table &&
                            !usersFacts.tabs &&
                            usersFacts.hits.every(([w, h]) => w >= 44 && h >= 44) &&
                            usersFacts.scroll <= 0,
                        JSON.stringify(usersFacts),
                    );
                    await snap("users", { full: true });

                    // ---- Make admin (AC4): ask first; the real promotion runs once, in the light run (the dark run looks at s2).
                    const whom = theme === "light" ? s3 : s2;
                    const rowOfS3 = `[...document.querySelectorAll(".cm-user")].find((r) => r.querySelector(".cm-user-email").textContent.trim() === ${q(whom.email)})`;
                    const nameS3 = `Verify Dash ${theme === "light" ? "s3" : "s2"} ${mark}`;
                    const clickMake = () =>
                        page.run(
                            `(() => { const b = (${rowOfS3}).querySelector(".cm-user-make"); b.focus(); b.click(); })()`,
                        );
                    const promoBefore = promotions().length;
                    await clickMake();
                    await waitDialog();
                    await sleep(250);
                    const mk = await dialog();
                    check(
                        `Make admin: the dialog names the user ("Make ${nameS3} an admin?"), says the e-mail gets full access, has Cancel and Make admin; nothing sent yet`,
                        mk.title.toUpperCase() === `MAKE ${nameS3} AN ADMIN?`.toUpperCase() &&
                            mk.text ===
                                `${whom.email} gets full access to the dashboard. This can't be undone here.` &&
                            JSON.stringify(mk.buttons.map((b) => b[0].toUpperCase())) ===
                                JSON.stringify(["CANCEL", "MAKE ADMIN"]) &&
                            mk.focus === "Cancel" &&
                            mk.modal === "true" &&
                            mk.hits.every(([w, h]) => w >= 44 && h >= 44) &&
                            promotions().length === promoBefore,
                        JSON.stringify(mk),
                    );
                    await snap("make-admin");
                    await page.run(`document.querySelector(".cm-confirm .btn-secondary").click()`);
                    await waitNoDialog();
                    await sleep(150);
                    check(
                        "Make admin: Cancel closes it, sends no PATCH, the row is still a shopper and the focus is back on MAKE ADMIN",
                        promotions().length === promoBefore &&
                            (await page.run(`!!(${rowOfS3}).querySelector(".cm-user-make")`)) &&
                            (await page.run(
                                `document.activeElement === (${rowOfS3}).querySelector(".cm-user-make")`,
                            )),
                    );

                    if (theme === "light") {
                        await clickMake();
                        await waitDialog();
                        const pauser = await pausePatches(state, `${base}/users/*`);
                        try {
                            pauser.hold();
                            await page.run(
                                `document.querySelector(".cm-confirm .btn-primary").click()`,
                            );
                            await pauser.paused();
                            const busy = await dialog();
                            await page.run(
                                `document.querySelector(".cm-confirm .btn-primary").click()`,
                            );
                            await pressEsc();
                            await sleep(300);
                            check(
                                "Make admin with the PATCH held: both dialog buttons are disabled, a second click and Esc do nothing, one request only",
                                busy.buttons.every((b) => b[1] === true) &&
                                    (await dialog()) !== null &&
                                    promotions().length === promoBefore + 1,
                                `${JSON.stringify(busy.buttons)}; ${promotions().length - promoBefore} PATCH`,
                            );
                            pauser.release();
                        } finally {
                            pauser.close();
                        }
                        await waitNoDialog();
                        await page.until(
                            `!!(${rowOfS3}).querySelector(".cm-chip-admin")`,
                            "the row to show the ADMIN chip",
                            8000,
                        );
                        const sentS = promotions().slice(promoBefore);
                        const s3Api = (
                            await json(await call("GET", "/users/all", admin.token))
                        ).users.find((u) => u.email === s3.email);
                        check(
                            "Make admin: exactly one PATCH /users/<id>/set-as-admin, no body needed, row shows the ADMIN chip (SHOPPER and MAKE ADMIN gone), API isAdmin true",
                            sentS.length === 1 &&
                                sentS[0].url === `${base}/users/${s3Api?._id}/set-as-admin` &&
                                s3Api?.isAdmin === true &&
                                (await page.run(
                                    `!(${rowOfS3}).querySelector(".cm-user-make, .cm-user-shopper")`,
                                )),
                            `${sentS.length} PATCH; API isAdmin ${s3Api?.isAdmin}`,
                        );
                        // The old token was signed before the promotion (no isAdmin in it): log in again.
                        const s3Old = await call("GET", "/users/all", s3.token);
                        const s3New = await loginToken({ email: s3.email, password: s3.password });
                        const s3Users = await call("GET", "/users/all", s3New.token);
                        await sessionAs(theme, s3New.token);
                        await open("/dashboard", ".cm-admin-table");
                        check(
                            "the promoted user logs in again: GET /users/all is 200 and /dashboard opens (h1 PRODUCTS); the older token is still a shopper's (403)",
                            s3Users.status === 200 &&
                                s3Old.status === 403 &&
                                (await where()) === "/dashboard" &&
                                (await text("main h1")).toUpperCase() === "PRODUCTS",
                            `new ${s3Users.status}, old ${s3Old.status}, ${await where()}`,
                        );
                        await sessionAs(theme, admin.token);
                    }
                }

                const errors = page.consoleErrors.slice(errorsBefore);
                checks.push({
                    check: "no console errors through the dashboard flow",
                    ok: errors.length === 0,
                    detail: errors.slice(0, 3).join(" | ") || "none",
                });
                return { width, ok: checks.every((x) => x.ok), checks, screenshots };
            } finally {
                for (const product of made) {
                    if (product?._id)
                        await call("PATCH", `/products/${product._id}/archive`, admin.token);
                }
                net.close();
                await page.run(`localStorage.clear()`).catch(() => {});
            }
        },
    },
    account: {
        about: "Account pages (ECA-35) against the local server. Guards: a guest on /profile and /orders ends on /login; the seed admin opens /profile (values equal GET /users/details) and /orders sends them to /dashboard with no GET /orders/my-orders from the page (the API answers 403); the nav shows ORDERS and PROFILE for a shopper (navbar row at 1440, drawer at 390 where a real tap on PROFILE closes it and opens /profile; the 390 bar stays 64px with the brand, cart icon and menu button and no row below; the theme switch is the rightmost item at 1440) and PROFILE only for the admin. Profile: a FRESH registered shopper (never the seed password) sees NAME, EMAIL, MOBILE NUMBER equal to GET /users/details and no password; a 640px centred column at 1440 (full width minus the gutters at 390), 44px+ inputs and button, no sideways scroll, surface and title colours are theme tokens; an empty current password, a 7-character new password and a confirm that differs show the DESIGN.md Copy lines and the browser sends no PATCH; a wrong current password sends one PATCH /users/update-password with exactly currentPassword and newPassword, the server answers 401 and the text `Current password is wrong.` shows under CURRENT PASSWORD (aria-invalid, aria-describedby, fields kept, no success line) and the old password still logs in; a valid change sends one PATCH (200), clears the fields, shows `Password changed.`, and the new password logs in while the old one answers 401. Orders: a fresh shopper (GET /orders/my-orders is 404) sees `No orders yet.` and a primary KEEP SHOPPING link to /; after two orders placed through the API the page lists them newest first, each card's date (14 Dec 2026 shape), `<name> × <n>` lines and TOTAL equal GET /orders/my-orders and GET /products/:id. Featured: four uniquely named products made with the admin API; the three FEATURED cards on / equal the top 3 of GET /products/active by createdOn (newest first), sit above Shop all, are three columns at 1440 and one at 390, and Shop all still lists every product; light and dark.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (value) => JSON.stringify(value);
            const json = (res) => res.json();
            const phone = width < 768;
            const mark = randomBytes(3).toString("hex");
            const JSON_HEADERS = { "Content-Type": "application/json" };
            const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
            const dateOf = new Intl.DateTimeFormat("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: "UTC",
            });
            const call = (method, path, token, body) =>
                fetch(`${base}${path}`, {
                    method,
                    headers: {
                        ...JSON_HEADERS,
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: body === undefined ? undefined : JSON.stringify(body),
                });
            const loginRes = async (credentials) => {
                const res = await call("POST", "/users/login", undefined, credentials);
                const body = await res.json().catch(() => ({}));
                return { status: res.status, token: body.access };
            };
            const admin = await loginRes(seedLogin("admin"));
            const made = [];
            const make = async (letter, price) => {
                const res = await call("POST", "/products", admin.token, {
                    name: `ECA-35 ${letter} ${width} ${mark}`,
                    description: `ECA-35 description ${letter} ${mark}`,
                    price,
                });
                const product = await res.json();
                made.push(product);
                await sleep(15);
                return product;
            };
            const register = async (label) => {
                const credentials = {
                    email: `verify-acct-${label}-${width}-${mark}@example.com`,
                    password: randomBytes(6).toString("hex"),
                };
                const res = await call("POST", "/users/register", undefined, {
                    firstName: "Verify",
                    lastName: `Account ${label} ${mark}`,
                    mobileNo: "09123456789",
                    ...credentials,
                });
                const { token } = await loginRes(credentials);
                return { status: res.status, token, ...credentials };
            };
            // One order: add the lines, check out once, empty the cart (the server does not).
            const order = async (token, lines) => {
                for (const [product, quantity] of lines) {
                    await call("POST", "/cart/add-to-cart", token, {
                        productId: product._id,
                        quantity,
                        subtotal: Math.round(quantity * product.price * 100) / 100,
                    });
                }
                const res = await call("POST", "/orders/checkout", token);
                await call("PUT", "/cart/clear-cart", token);
                return res.status;
            };
            const where = () => page.run(`location.pathname + location.search`);
            const text = (selector) =>
                page.run(`document.querySelector(${q(selector)})?.textContent.trim() ?? null`);
            const open = async (path, ready) => {
                await page.navigate(at(path));
                await page.waitFor(ready, 15000);
                await settle(page);
            };
            const sessionAs = async (theme, token) => {
                await page.navigate(BASE);
                await page.run(
                    `localStorage.clear(); localStorage.setItem("theme", ${q(theme)});` +
                        (token ? ` localStorage.setItem("token", ${q(token)})` : ""),
                );
            };
            const fill = (id, value) =>
                page.run(`(() => {
                    const el = document.querySelector("#profile-${id}");
                    el.value = ${q(value)};
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                })()`);
            const fillAll = async (current, next, confirm) => {
                await fill("currentPassword", current);
                await fill("newPassword", next);
                await fill("confirm", confirm);
            };
            const save = async () => {
                await page.run(`document.querySelector("main form button[type=submit]").click()`);
                await sleep(500);
            };
            const patches = () =>
                net.requests.filter(
                    (r) => r.method === "PATCH" && r.url === `${base}/users/update-password`,
                );
            const patchStatuses = () =>
                net.responses
                    .filter(
                        (r) =>
                            r.url === `${base}/users/update-password` &&
                            (r.type === "Fetch" || r.type === "XHR"),
                    )
                    .map((r) => r.status);
            const myOrdersRequests = () =>
                net.requests.filter(
                    (r) => r.url === `${base}/orders/my-orders` && r.method === "GET",
                );
            const tap = async (x, y) => {
                await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                for (const type of ["mousePressed", "mouseReleased"]) {
                    await page.send("Input.dispatchMouseEvent", {
                        type,
                        x,
                        y,
                        button: "left",
                        clickCount: 1,
                    });
                }
                await sleep(200);
            };
            const centreOf = (r) => [r.x + r.w / 2, r.y + r.h / 2];
            const rectOf = (selector) =>
                page.run(`(() => {
                    const el = document.querySelector(${q(selector)});
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
                })()`);
            const overflow = () =>
                page.run(
                    `document.documentElement.scrollWidth - document.documentElement.clientWidth`,
                );
            // A token's computed colour: the browser resolves `var(--name)` on a probe element.
            const tokenColor = (name) =>
                page.run(`(() => {
                    const probe = document.createElement("span");
                    probe.style.color = "var(--${name})";
                    document.body.appendChild(probe);
                    const colour = getComputedStyle(probe).color;
                    probe.remove();
                    return colour;
                })()`);
            const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            const COPY = readFileSync(join(root, "DESIGN.md"), "utf8");
            const WORDS = {
                wrong: "Current password is wrong.",
                short: "Use 8 or more characters.",
                match: "Passwords don't match.",
                current: "Enter your current password.",
                saved: "Password changed.",
                empty: "No orders yet.",
            };
            const errorsBefore = page.consoleErrors.length;

            try {
                // ---- Data through the API (the browser only reads and clicks).
                const F = [];
                for (const letter of ["F1", "F2", "F3", "F4"])
                    F.push(await make(letter, 10 + F.length));
                const p = await register("p");
                let pw = p.password; // the current password of p (it changes once, in the light pass)
                const e = await register("e");
                const s = await register("s");
                checks.push({
                    check: "API: four products (201) and three fresh shoppers (201) made; every new string is in DESIGN.md Copy",
                    ok:
                        F.every((x) => x._id) &&
                        [p, e, s].every((x) => x.status === 201 && x.token) &&
                        Object.values(WORDS).every((w) => COPY.replace(/\s+/g, " ").includes(w)),
                    detail: `${[p, e, s].map((x) => x.status).join("/")}`,
                });

                // ---- API facts behind the screens.
                const detailsRes = await call("GET", "/users/details", p.token);
                const details = await json(detailsRes);
                const emptyRes = await call("GET", "/orders/my-orders", e.token);
                const adminOrders = await call("GET", "/orders/my-orders", admin.token);
                const wrongRes = await call("PATCH", "/users/update-password", p.token, {
                    currentPassword: "wrong-pass",
                    newPassword: "longenough1",
                });
                const wrongBody = await json(wrongRes);
                const stillOld = await loginRes({ email: p.email, password: p.password });
                const noCurrent = await call("PATCH", "/users/update-password", p.token, {
                    newPassword: "longenough1",
                });
                checks.push({
                    check: "API: GET /users/details 200 (no password in the user shown); fresh shopper GET /orders/my-orders 404; admin 403; PATCH /users/update-password with a wrong or missing current password is 401 `Current password is wrong.` and the old password still logs in",
                    ok:
                        detailsRes.status === 200 &&
                        details.email === p.email &&
                        emptyRes.status === 404 &&
                        adminOrders.status === 403 &&
                        wrongRes.status === 401 &&
                        wrongBody.message === WORDS.wrong &&
                        noCurrent.status === 401 &&
                        stillOld.status === 200,
                    detail: `${detailsRes.status}/${emptyRes.status}/${adminOrders.status}/${wrongRes.status}/${noCurrent.status}/${stillOld.status}`,
                });
                const A = await make("A", 18);
                const B = await make("B", 32);
                const codes = [
                    await order(s.token, [
                        [A, 2],
                        [B, 1],
                    ]),
                ];
                await sleep(1100);
                codes.push(await order(s.token, [[B, 3]]));
                const myOrdersRes = await call("GET", "/orders/my-orders", s.token);
                const myOrders = (await json(myOrdersRes)).orders ?? [];
                checks.push({
                    check: "API: two orders placed by the shopper `s` (checkout 201 each) and GET /orders/my-orders lists both (200)",
                    ok:
                        codes.every((c) => c === 201) &&
                        myOrdersRes.status === 200 &&
                        myOrders.length === 2,
                    detail: `${codes.join("/")}, ${myOrdersRes.status}, ${myOrders.length} orders`,
                });
                const activeRes = await call("GET", "/products/active");
                const active = await json(activeRes);
                const byNewest = [...active].sort(
                    (a, b) => new Date(b.createdOn).getTime() - new Date(a.createdOn).getTime(),
                );
                const top3 = byNewest.slice(0, 3).map((x) => x.name);
                checks.push({
                    check: "API: GET /products/active is 200, every product has createdOn, and the newest three are ours",
                    ok:
                        activeRes.status === 200 &&
                        active.every((x) => x.createdOn) &&
                        top3.every((name) => name.startsWith("ECA-35")),
                    detail: top3.join(" | "),
                });

                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const snap = async (name, options) =>
                        screenshots.push(await shot(`account-${name}-${theme}-${width}`, options));
                    const surface = theme === "dark" ? "#326e43" : "#fbf9f4";
                    const rgb = (hex) =>
                        `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

                    // ---- Guards: a guest goes to Log in.
                    await sessionAs(theme, null);
                    for (const path of ["/profile", "/orders"]) {
                        await page.navigate(at(path));
                        await page.waitFor("main h1", 15000);
                        await settle(page);
                        check(
                            `guest on ${path} ends on /login`,
                            (await where()) === "/login",
                            await where(),
                        );
                    }

                    // ---- Profile (fresh shopper p).
                    await sessionAs(theme, p.token);
                    await open("/profile", "main form");
                    const view = await page.run(`(() => {
                        const pick = (key) => document.querySelector('[data-profile="' + key + '"]')?.textContent.trim() ?? null;
                        return {
                            h1: document.querySelector("main h1").textContent.trim(),
                            h1Upper: getComputedStyle(document.querySelector("main h1")).textTransform,
                            name: pick("name"), email: pick("email"), mobile: pick("mobile"),
                            labels: [...document.querySelectorAll(".cm-profile-item dt")].map((el) => el.textContent.trim().toUpperCase()),
                            list: document.querySelector(".cm-profile-list").textContent,
                            fields: [...document.querySelectorAll("main form label")].map((el) => el.textContent.trim().toUpperCase()),
                            types: [...document.querySelectorAll("main form input")].map((el) => el.type),
                            button: document.querySelector("main form button[type=submit]").textContent.trim().toUpperCase(),
                            primaries: document.querySelectorAll("main .btn-primary").length,
                        };
                    })()`);
                    check(
                        "/profile: h1 PROFILE; NAME / EMAIL / MOBILE NUMBER equal GET /users/details (first + last name, e-mail, mobileNo), no password in the details",
                        view.h1.toUpperCase() === "PROFILE" &&
                            view.name === `${details.firstName} ${details.lastName}` &&
                            view.email === details.email &&
                            view.mobile === details.mobileNo &&
                            same(view.labels, ["NAME", "EMAIL", "MOBILE NUMBER"]) &&
                            !/password/i.test(view.list),
                        JSON.stringify({ name: view.name, email: view.email, mobile: view.mobile }),
                    );
                    check(
                        "change password form: CURRENT PASSWORD / NEW PASSWORD / CONFIRM NEW PASSWORD (password inputs) and one primary button SAVE PASSWORD",
                        same(view.fields, [
                            "CURRENT PASSWORD",
                            "NEW PASSWORD",
                            "CONFIRM NEW PASSWORD",
                        ]) &&
                            view.types.every((t) => t === "password") &&
                            view.button === "SAVE PASSWORD" &&
                            view.primaries === 1,
                        JSON.stringify({ fields: view.fields, button: view.button }),
                    );
                    const geo = await page.run(`(() => {
                        const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, w: b.width, h: b.height, r: b.right }; };
                        const col = r(document.querySelector(".cm-account"));
                        const cards = [...document.querySelectorAll(".cm-profile-card")].map((el) => ({ ...r(el), bg: getComputedStyle(el).backgroundColor }));
                        return {
                            vw: document.documentElement.clientWidth,
                            col, cards,
                            inputs: [...document.querySelectorAll("main form input")].map((el) => r(el).h),
                            button: r(document.querySelector("main form button[type=submit]")).h,
                            title: getComputedStyle(document.querySelector("main h1")).color,
                        };
                    })()`);
                    const colOk = phone
                        ? geo.col.w <= 640 &&
                          geo.col.x >= 0 &&
                          near(geo.col.x, geo.vw - geo.col.r, 1.5)
                        : near(geo.col.w, 640) && near(geo.col.x, (geo.vw - 640) / 2);
                    check(
                        phone
                            ? "column fits the phone with equal side gutters, both cards fill it"
                            : "column is 640px and centred at 1440; both cards fill it",
                        colOk &&
                            geo.cards.every(
                                (c) =>
                                    near(c.w, geo.col.w) &&
                                    near(c.x, geo.col.x) &&
                                    c.bg === rgb(surface),
                            ),
                        JSON.stringify({ col: geo.col, vw: geo.vw }),
                    );
                    check(
                        "inputs and SAVE PASSWORD are 44px+ high, no sideways scroll, title colour is the Primary token",
                        geo.inputs.every((h) => h >= 44) &&
                            geo.button >= 44 &&
                            (await overflow()) <= 0 &&
                            geo.title === (await tokenColor("primary")),
                        JSON.stringify({
                            inputs: geo.inputs,
                            button: geo.button,
                            title: geo.title,
                        }),
                    );
                    await snap("profile");

                    // Invalid: nothing is sent.
                    const patchBefore = patches().length;
                    await fillAll("", "short", "other");
                    await save();
                    const bad = await page.run(`(() => ({
                        errors: [...document.querySelectorAll("main .cm-field-error")].map((el) => el.textContent.trim()),
                        invalid: [...document.querySelectorAll("main form input")].map((el) => el.getAttribute("aria-invalid")),
                        success: !!document.querySelector(".cm-alert-success"),
                        colour: getComputedStyle(document.querySelector("main .cm-field-error")).color,
                    }))()`);
                    check(
                        "empty current + short new + different confirm: the three DESIGN.md error lines show, every input aria-invalid, and the browser sent no PATCH",
                        same(bad.errors, [WORDS.current, WORDS.short, WORDS.match]) &&
                            bad.invalid.every((v) => v === "true") &&
                            !bad.success &&
                            patches().length === patchBefore &&
                            bad.colour === (await tokenColor("error")),
                        `${patches().length - patchBefore} PATCH; ${JSON.stringify(bad.errors)}`,
                    );
                    await snap("profile-errors");
                    await fillAll(pw, "1234567", "1234567");
                    await save();
                    const seven = await text("#profile-newPassword-error");
                    check(
                        "a 7-character new password that matches its confirm is refused in the form (no PATCH)",
                        seven === WORDS.short && patches().length === patchBefore,
                        `${seven}; ${patches().length - patchBefore} PATCH`,
                    );

                    // Wrong current password: one PATCH, 401, the server's text under the field.
                    await open("/profile", "main form");
                    const wrongBefore = patches().length;
                    const statusBefore = patchStatuses().length;
                    await fillAll("wrong-pass", "longenough1", "longenough1");
                    await save();
                    await page.until(
                        `!!document.querySelector("#profile-currentPassword-error")`,
                        "the 401 text under CURRENT PASSWORD",
                        8000,
                    );
                    const wrong = await page.run(`(() => {
                        const input = document.querySelector("#profile-currentPassword");
                        return {
                            error: document.querySelector("#profile-currentPassword-error").textContent.trim(),
                            invalid: input.getAttribute("aria-invalid"),
                            described: input.getAttribute("aria-describedby"),
                            kept: [...document.querySelectorAll("main form input")].map((el) => el.value),
                            success: !!document.querySelector(".cm-alert-success"),
                            banner: !!document.querySelector(".cm-banner-error"),
                        };
                    })()`);
                    const wrongSent = patches().slice(wrongBefore);
                    check(
                        "wrong current password: one PATCH with exactly currentPassword and newPassword, the browser saw 401, `Current password is wrong.` shows under CURRENT PASSWORD (aria-invalid, aria-describedby), fields kept, no success line",
                        wrongSent.length === 1 &&
                            same(Object.keys(JSON.parse(wrongSent[0].postData ?? "{}")).sort(), [
                                "currentPassword",
                                "newPassword",
                            ]) &&
                            same(patchStatuses().slice(statusBefore), [401]) &&
                            wrong.error === WORDS.wrong &&
                            wrong.invalid === "true" &&
                            wrong.described === "profile-currentPassword-error" &&
                            same(wrong.kept, ["wrong-pass", "longenough1", "longenough1"]) &&
                            !wrong.success &&
                            !wrong.banner,
                        JSON.stringify({
                            sent: wrongSent.length,
                            statuses: patchStatuses().slice(statusBefore),
                            error: wrong.error,
                        }),
                    );
                    await snap("profile-wrong");
                    const stillOld2 = await loginRes({ email: p.email, password: pw });
                    check(
                        "after the 401 nothing changed: the current password still logs in (200)",
                        stillOld2.status === 200,
                        `${stillOld2.status}`,
                    );

                    // Valid change (light only: the password changes once).
                    if (theme === "light") {
                        await open("/profile", "main form");
                        const okBefore = patches().length;
                        const okStatus = patchStatuses().length;
                        const next = `new-${mark}-${width}`;
                        await fillAll(pw, next, next);
                        await save();
                        await page.until(
                            `!!document.querySelector(".cm-alert-success")`,
                            "the success line",
                            8000,
                        );
                        const done = await page.run(`(() => ({
                            line: document.querySelector(".cm-alert-success").textContent.trim(),
                            role: document.querySelector(".cm-alert-success").getAttribute("role"),
                            values: [...document.querySelectorAll("main form input")].map((el) => el.value),
                            errors: document.querySelectorAll("main .cm-field-error").length,
                        }))()`);
                        const sentOk = patches().slice(okBefore);
                        const bodyOk = JSON.parse(sentOk[0]?.postData ?? "{}");
                        const newLogin = await loginRes({ email: p.email, password: next });
                        const oldLogin = await loginRes({ email: p.email, password: pw });
                        check(
                            "valid change: one PATCH (200) with exactly currentPassword and newPassword, fields cleared, `Password changed.` (role status), the new password logs in (200) and the old one is refused (401)",
                            sentOk.length === 1 &&
                                same(Object.keys(bodyOk).sort(), [
                                    "currentPassword",
                                    "newPassword",
                                ]) &&
                                bodyOk.currentPassword === pw &&
                                bodyOk.newPassword === next &&
                                same(patchStatuses().slice(okStatus), [200]) &&
                                done.line === WORDS.saved &&
                                done.role === "status" &&
                                done.values.every((v) => v === "") &&
                                done.errors === 0 &&
                                newLogin.status === 200 &&
                                oldLogin.status === 401,
                            JSON.stringify({
                                sent: sentOk.length,
                                statuses: patchStatuses().slice(okStatus),
                                line: done.line,
                                newLogin: newLogin.status,
                                oldLogin: oldLogin.status,
                            }),
                        );
                        pw = next;
                        await snap("profile-saved");
                    }

                    // ---- Orders: empty (fresh shopper e).
                    await sessionAs(theme, e.token);
                    const ordersMark = net.responses.length;
                    await open("/orders", ".cm-account-empty");
                    const empty = await page.run(`(() => {
                        const link = document.querySelector(".cm-account-empty a.btn-primary");
                        const r = link.getBoundingClientRect();
                        return {
                            h1: document.querySelector("main h1").textContent.trim().toUpperCase(),
                            line: document.querySelector(".cm-account-empty .cm-empty").textContent.trim(),
                            link: link.textContent.trim().toUpperCase(),
                            href: link.getAttribute("href"),
                            h: r.height,
                            cards: document.querySelectorAll(".cm-order").length,
                            alert: !!document.querySelector("[role=alert]"),
                            bg: getComputedStyle(document.querySelector(".cm-account-empty")).backgroundColor,
                            primaries: document.querySelectorAll("main .btn-primary").length,
                        };
                    })()`);
                    const emptySeen = net.responses
                        .slice(ordersMark)
                        .filter(
                            (r) =>
                                r.url === `${base}/orders/my-orders` &&
                                (r.type === "Fetch" || r.type === "XHR"),
                        )
                        .map((r) => r.status);
                    check(
                        "/orders, fresh shopper (the browser saw 404 from GET /orders/my-orders): h1 ORDER HISTORY, `No orders yet.`, one primary KEEP SHOPPING link to / (44px+), no order cards, no alert, Surface card",
                        empty.h1 === "ORDER HISTORY" &&
                            empty.line === WORDS.empty &&
                            empty.link === "KEEP SHOPPING" &&
                            empty.href === "/" &&
                            empty.h >= 44 &&
                            empty.cards === 0 &&
                            !empty.alert &&
                            empty.bg === rgb(surface) &&
                            empty.primaries === 1 &&
                            same(emptySeen, [404]),
                        JSON.stringify({ ...empty, seen: emptySeen }),
                    );
                    await snap("orders-empty");

                    // ---- Orders: the list (shopper s).
                    await sessionAs(theme, s.token);
                    await open("/orders", ".cm-order");
                    const list = await page.run(`(() => ({
                        h1: document.querySelector("main h1").textContent.trim().toUpperCase(),
                        cards: [...document.querySelectorAll(".cm-account-orders .cm-order")].map((card) => ({
                            date: card.querySelector(".cm-order-date").textContent.trim(),
                            lines: [...card.querySelectorAll(".cm-order-items li")].map((li) => li.textContent.trim()),
                            label: card.querySelector(".cm-order-total .label").textContent.trim().toUpperCase(),
                            total: card.querySelector(".cm-order-amount").textContent.trim(),
                            bg: getComputedStyle(card).backgroundColor,
                            nums: getComputedStyle(card.querySelector(".cm-order-amount")).fontVariantNumeric,
                        })),
                    }))()`);
                    const names = new Map([A, B].map((x) => [x._id, x.name]));
                    const wantCards = [...myOrders]
                        .sort((a, b) => new Date(b.orderedOn) - new Date(a.orderedOn))
                        .map((o) => ({
                            date: dateOf.format(new Date(o.orderedOn)),
                            lines: o.productsOrdered.map(
                                (i) => `${names.get(i.productId)} × ${i.quantity}`,
                            ),
                            total: usd.format(o.totalPrice),
                        }));
                    check(
                        "/orders, shopper with two orders: newest first, and each card's date (14 Dec 2026 shape), `<name> × <n>` lines and TOTAL equal GET /orders/my-orders + GET /products/:id",
                        list.h1 === "ORDER HISTORY" &&
                            list.cards.length === 2 &&
                            list.cards.every(
                                (c, i) =>
                                    c.date === wantCards[i].date &&
                                    /^\d{1,2} [A-Z][a-z]{2} \d{4}$/.test(c.date) &&
                                    same(c.lines, wantCards[i].lines) &&
                                    c.total === wantCards[i].total &&
                                    c.label === "TOTAL" &&
                                    c.bg === rgb(surface) &&
                                    c.nums.includes("tabular-nums"),
                            ),
                        JSON.stringify({
                            page: list.cards.map((c) => [c.date, c.lines, c.total]),
                            api: wantCards,
                        }),
                    );
                    const ogeo = await page.run(`(() => {
                        const col = document.querySelector(".cm-account").getBoundingClientRect();
                        return { vw: document.documentElement.clientWidth, x: col.x, w: col.width, r: col.right };
                    })()`);
                    check(
                        phone
                            ? "orders column fits the phone with equal gutters, no sideways scroll"
                            : "orders column is 640px and centred at 1440, no sideways scroll",
                        (phone
                            ? ogeo.w <= 640 && near(ogeo.x, ogeo.vw - ogeo.r, 1.5)
                            : near(ogeo.w, 640) && near(ogeo.x, (ogeo.vw - 640) / 2)) &&
                            (await overflow()) <= 0,
                        JSON.stringify(ogeo),
                    );
                    await snap("orders");

                    // ---- Admin: Profile opens, Orders does not.
                    await sessionAs(theme, admin.token);
                    await open("/profile", "main form");
                    const adminMe = await json(await call("GET", "/users/details", admin.token));
                    const adminView = await page.run(`(() => ({
                        name: document.querySelector('[data-profile="name"]').textContent.trim(),
                        email: document.querySelector('[data-profile="email"]').textContent.trim(),
                        nav: [...document.querySelectorAll(".cm-nav .navbar-nav > *")].map((el) => el.classList.contains("cm-dash") ? "Dashboard" : el.textContent.trim()),
                    }))()`);
                    check(
                        "admin on /profile: values equal GET /users/details; nav is Shop / Dashboard / Profile / Log out (no Orders link)",
                        (await where()) === "/profile" &&
                            adminView.name === `${adminMe.firstName} ${adminMe.lastName}` &&
                            adminView.email === adminMe.email &&
                            same(adminView.nav, ["Shop", "Dashboard", "Profile", "Log out"]),
                        JSON.stringify(adminView),
                    );
                    const adminOrdersMark = myOrdersRequests().length;
                    await page.navigate(at("/orders"));
                    await page.waitFor("main h1", 15000);
                    await settle(page);
                    check(
                        "admin on /orders ends on /dashboard and the page sent no GET /orders/my-orders (the API answers 403)",
                        (await where()) === "/dashboard" &&
                            myOrdersRequests().length === adminOrdersMark &&
                            adminOrders.status === 403,
                        `${await where()}; ${myOrdersRequests().length - adminOrdersMark} requests`,
                    );

                    // ---- Nav: shopper links, bar and drawer.
                    await sessionAs(theme, s.token);
                    await open("/", ".cm-featured, .cm-product-grid");
                    const nav = await page.run(`(() => {
                        const bar = document.querySelector(".cm-nav");
                        const inner = document.querySelector(".cm-nav-inner");
                        const shown = (el) => { const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== "none" && r.width > 0; };
                        const links = [...document.querySelectorAll(".cm-nav .navbar-nav > *")].map((el) => ({ text: el.textContent.trim().replace(/\\d+$/, ""), href: el.getAttribute("href"), shown: shown(el) }));
                        const toggle = document.querySelector(".cm-theme-toggle");
                        const rights = [...document.querySelectorAll(".cm-nav a, .cm-nav button")].filter(shown).map((el) => el.getBoundingClientRect().right);
                        return {
                            barH: bar.getBoundingClientRect().height,
                            kids: [...inner.children].filter((el) => !el.classList.contains("offcanvas") && shown(el)).map((el) => el.classList.contains("cm-brand") ? "brand" : el.classList.contains("cm-cart-link") ? "cart" : el.classList.contains("navbar-toggler") ? "menu" : el.className),
                            links,
                            toggleRight: toggle.getBoundingClientRect().right,
                            maxRight: Math.max(...rights),
                        };
                    })()`);
                    const want = ["Shop", "Cart", "Orders", "Profile", "Log out"];
                    if (phone) {
                        check(
                            "390 bar: 64px high with only the brand, the cart icon and the menu button (no row of links under it)",
                            near(nav.barH, 64, 1) && same(nav.kids, ["brand", "cart", "menu"]),
                            JSON.stringify({ barH: nav.barH, kids: nav.kids }),
                        );
                        const menu = await rectOf(".navbar-toggler");
                        await tap(...centreOf(menu));
                        await page.waitFor("#main-nav.show", 8000);
                        await sleep(400);
                        const drawerLinks = await page.run(
                            `[...document.querySelectorAll("#main-nav .navbar-nav > *")].map((el) => el.textContent.trim().replace(/\\d+$/, ""))`,
                        );
                        const profile = await page.run(`(() => {
                            const el = [...document.querySelectorAll("#main-nav .nav-link")].find((a) => a.textContent.trim() === "Profile");
                            const r = el.getBoundingClientRect();
                            return { x: r.x, y: r.y, w: r.width, h: r.height };
                        })()`);
                        const toggleLast = await page.run(
                            `document.querySelector("#main-nav .offcanvas-body").lastElementChild.classList.contains("cm-theme-toggle")`,
                        );
                        check(
                            "390 drawer lists Shop / Cart / Orders / Profile / Log out with the theme switch last",
                            same(drawerLinks, want) && toggleLast,
                            JSON.stringify(drawerLinks),
                        );
                        await tap(...centreOf(profile));
                        await page.until(
                            `location.pathname === "/profile"`,
                            "PROFILE to open",
                            8000,
                        );
                        await page.until(
                            `!document.querySelector("#main-nav.show")`,
                            "the drawer to close",
                            8000,
                        );
                        check(
                            "a real tap on PROFILE in the drawer opens /profile and closes the drawer",
                            (await where()) === "/profile",
                            await where(),
                        );
                    } else {
                        check(
                            "1440 navbar row shows Shop / Cart / Orders / Profile / Log out, all visible, no menu button",
                            same(
                                nav.links.map((l) => l.text),
                                want,
                            ) &&
                                nav.links.every((l) => l.shown) &&
                                nav.links[2].href === "/orders" &&
                                nav.links[3].href === "/profile" &&
                                !nav.kids.includes("menu"),
                            JSON.stringify(nav.links),
                        );
                        check(
                            "1440: the theme switch is the rightmost element of the bar",
                            near(nav.toggleRight, nav.maxRight, 0.6),
                            `${nav.toggleRight} vs ${nav.maxRight}`,
                        );
                    }

                    // ---- Featured on Home (guest).
                    await sessionAs(theme, null);
                    await open("/", ".cm-featured");
                    const home = await page.run(`(() => {
                        const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
                        const feat = document.querySelector(".cm-featured");
                        const grid = document.querySelector(".cm-catalog");
                        return {
                            heading: feat.querySelector("h2").textContent.trim().toUpperCase(),
                            gridHeading: grid.querySelector("h2").textContent.trim().toUpperCase(),
                            names: [...feat.querySelectorAll(".cm-product-name")].map((el) => el.textContent.trim()),
                            cards: [...feat.querySelectorAll(".cm-product-card")].map(box),
                            featY: box(feat).y,
                            gridY: box(grid).y,
                            gridNames: [...grid.querySelectorAll(".cm-product-name")].map((el) => el.textContent.trim()),
                            container: box(feat),
                        };
                    })()`);
                    const columns = new Set(home.cards.map((c) => c.x)).size;
                    check(
                        "Home: FEATURED above SHOP ALL; the three cards equal the top 3 of GET /products/active by createdOn (newest first); Shop all still lists every active product",
                        home.heading === "FEATURED" &&
                            home.gridHeading === "SHOP ALL" &&
                            home.featY < home.gridY &&
                            same(home.names, top3) &&
                            same([...home.gridNames].sort(), active.map((x) => x.name).sort()),
                        JSON.stringify({ page: home.names, api: top3 }),
                    );
                    check(
                        phone
                            ? "featured is one full-width column at 390 (cards 44px+ high, no sideways scroll)"
                            : "featured is three equal columns at 1440 (cards 44px+ high, no sideways scroll)",
                        (phone
                            ? columns === 1 &&
                              home.cards.every((c) => near(c.w, home.container.w, 2))
                            : columns === 3 &&
                              home.cards.every((c) => near(c.w, home.cards[0].w, 1))) &&
                            home.cards.every((c) => c.h >= 44) &&
                            (await overflow()) <= 0,
                        JSON.stringify(home.cards),
                    );
                    await snap("home-featured", { full: true });
                }

                const errors = page.consoleErrors.slice(errorsBefore);
                checks.push({
                    check: "no console errors through the account flow",
                    ok: errors.length === 0,
                    detail: errors.slice(0, 3).join(" | ") || "none",
                });
                return { width, ok: checks.every((x) => x.ok), checks, screenshots };
            } finally {
                for (const product of made) {
                    if (product?._id)
                        await call("PATCH", `/products/${product._id}/archive`, admin.token);
                }
                net.close();
                await page.run(`localStorage.clear()`).catch(() => {});
            }
        },
    },
    login: {
        about: "Log in against the local server: guest page and nav, empty submit (no request), wrong password 401 and unknown email 404 (same banner, no token), seeded shopper -> / and seeded admin -> /dashboard (token, server role), reload keeps the session, Log out -> /login with the guest nav, /dashboard and /admin guards (the admin typing /admin ends on /dashboard), after-register notice (exact text, ECA-31), logged-in shopper and admin on /login and /register land on / and /dashboard with the token kept, guests still open both, nav and footer per role, layout facts; light and dark.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (selector) => JSON.stringify(selector);
            const text = (selector) =>
                page.run(`document.querySelector(${q(selector)})?.textContent.trim() ?? null`);
            const fill = (id, value) =>
                page.run(`(() => {
                    const el = document.querySelector("#login-${id}");
                    el.value = ${JSON.stringify(value)};
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                })()`);
            const calls = (path) =>
                net.responses.filter(
                    (r) => r.url === `${base}${path}` && (r.type === "Fetch" || r.type === "XHR"),
                );
            const statuses = (path, mark) =>
                calls(path)
                    .slice(mark)
                    .map((r) => r.status);
            const location = () => page.run(`location.pathname + location.search`);
            const token = () => page.run(`localStorage.getItem("token")`);
            const navList = () =>
                page.run(`[...document.querySelectorAll(".cm-nav .navbar-nav > *")].map((el) =>
                    el.classList.contains("cm-dash")
                        ? ["Dashboard", el.querySelector(".cm-dash-link").getAttribute("href")]
                        : [el.textContent.trim(), el.getAttribute("href")],
                )`);
            const submit = async () => {
                await page.run(`document.querySelector("main form button[type=submit]").click()`);
                await sleep(400);
            };
            const open = async (path) => {
                await page.navigate(at(path));
                await page.waitFor("main h1", 15000);
                await settle(page);
            };
            const openLogin = async (path = "/login") => {
                await open(path);
                await page.waitFor("main form", 15000);
            };
            const signIn = async (role) => {
                const { email, password } = seedLogin(role);
                await openLogin();
                await fill("email", email);
                await fill("password", password);
                await submit();
                await page.until(
                    `location.pathname !== "/login"`,
                    `${role} to leave Log in`,
                    10000,
                );
                await settle(page);
            };
            const logOut = async () => {
                await page.run(
                    `[...document.querySelectorAll(".cm-nav button.nav-link")].find((b) => b.textContent.trim() === "Log out").click()`,
                );
                await page.until(`location.pathname === "/login"`, "Log out to reach /login", 8000);
                await settle(page);
            };
            // The page's own token, sent to the server from the page; only role facts come back.
            const serverSays = () =>
                page.run(`fetch(${JSON.stringify(base)} + "/users/details", {
                    headers: { Authorization: "Bearer " + localStorage.getItem("token") },
                }).then(async (r) => {
                    const body = await r.json();
                    return { status: r.status, email: body.email, isAdmin: body.isAdmin };
                })`);
            const GUEST = [
                ["Shop", "/"],
                ["Log in", "/login"],
                ["Register", "/register"],
            ];
            const SHOPPER = [
                ["Shop", "/"],
                ["Cart", "/cart"],
                ["Orders", "/orders"],
                ["Profile", "/profile"],
                ["Log out", null],
            ];
            const ADMIN = [
                ["Shop", "/"],
                ["Dashboard", "/dashboard"],
                ["Profile", "/profile"],
                ["Log out", null],
            ];
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            const rgb = (hex) =>
                `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
            const shopper = seedLogin("shopper");

            try {
                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const suffix = theme === "dark" ? "-dark" : "";
                    const snap = async (name) =>
                        screenshots.push(
                            await shot(`login-${name}-${width}${suffix}`, { full: true }),
                        );

                    await page.navigate(BASE);
                    await page.run(
                        `localStorage.clear(); localStorage.setItem("theme", "${theme}")`,
                    );

                    // Guest page: form, nav, brand, footer, layout facts (AC5, AC7).
                    await openLogin();
                    check(
                        "data-theme is set",
                        (await page.run(`document.documentElement.dataset.theme`)) === theme,
                    );
                    const form = await page.run(`(() => {
                        const inputs = [...document.querySelectorAll("main form input")];
                        const box = (el) => {
                            const r = el.getBoundingClientRect();
                            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
                        };
                        const h1 = box(document.querySelector("main h1"));
                        const col = box(document.querySelector(".cm-auth-form"));
                        const art = box(document.querySelector(".cm-auth-art"));
                        return {
                            labels: inputs.map((i) => document.querySelector('label[for="' + i.id + '"]')?.textContent.trim() ?? null),
                            types: inputs.map((i) => i.type),
                            complete: inputs.map((i) => i.autocomplete),
                            h1: document.querySelector("main h1").textContent.trim(),
                            h1Case: getComputedStyle(document.querySelector("main h1")).textTransform,
                            button: document.querySelector("main form button[type=submit]").textContent.trim(),
                            buttons: document.querySelectorAll("main button").length,
                            lead: document.querySelector(".cm-auth-lead") !== null,
                            inputHeights: inputs.map((i) => Math.round(i.getBoundingClientRect().height)),
                            buttonHeight: Math.round(document.querySelector("main form button[type=submit]").getBoundingClientRect().height),
                            registerLink: (() => {
                                const a = document.querySelector("main .cm-auth-switch a");
                                const r = a.getBoundingClientRect();
                                return { text: a.textContent.trim(), href: a.getAttribute("href"), height: Math.round(r.height) };
                            })(),
                            h1Centre: Math.round((h1.left + h1.right) / 2),
                            colCentre: Math.round((col.left + col.right) / 2),
                            colWidth: Math.round(col.width),
                            twoColumns: art.right <= col.left + 1 && Math.abs(art.top - col.top) < art.height,
                            stacked: col.top >= art.bottom - 1,
                            artHeight: Math.round(art.height),
                            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                            alerts: document.querySelectorAll("[role=alert], [role=status]").length,
                            state: document.querySelector("[data-state]")?.dataset.state ?? null,
                        };
                    })()`);
                    check(
                        "labels are Email and Password",
                        same(form.labels, ["Email", "Password"]) &&
                            same(form.types, ["email", "password"]) &&
                            same(form.complete, ["username", "current-password"]),
                        JSON.stringify([form.labels, form.types, form.complete]),
                    );
                    check(
                        "h1 is Log in, no lead line",
                        form.h1 === "Log in" && !form.lead,
                        form.h1,
                    );
                    check(
                        "one primary button, labelled Log in",
                        form.button === "Log in" && form.buttons === 1,
                        `${form.button}, ${form.buttons} button(s)`,
                    );
                    check(
                        "switch line links to Register",
                        form.registerLink.text === "Register" &&
                            form.registerLink.href === "/register" &&
                            form.registerLink.height >= 44,
                        JSON.stringify(form.registerLink),
                    );
                    check(
                        "inputs and button are at least 44px high",
                        form.inputHeights.every((h) => h >= 44) && form.buttonHeight >= 44,
                        `${form.inputHeights.join("/")} and ${form.buttonHeight}`,
                    );
                    check(
                        "h1 is centred over the form column",
                        Math.abs(form.h1Centre - form.colCentre) <= 2,
                        `${form.h1Centre} vs ${form.colCentre}`,
                    );
                    check("no sideways scroll", form.overflow <= 0, `overflow ${form.overflow}px`);
                    check(
                        "no banner and no notice on a plain visit",
                        form.alerts === 0 && form.state === null,
                    );
                    if (width >= 992) {
                        check(
                            "two columns: art left, form right",
                            form.twoColumns && !form.stacked,
                            JSON.stringify({ twoColumns: form.twoColumns }),
                        );
                        check("form column is 480px", form.colWidth === 480, `${form.colWidth}px`);
                    } else {
                        check(
                            "stacked: art banner above the form",
                            form.stacked && form.artHeight === 180,
                            `art ${form.artHeight}px`,
                        );
                    }
                    const chrome = await page.run(`(() => {
                        const nav = document.querySelector(".cm-nav");
                        const inner = nav.querySelector(".cm-nav-inner");
                        const footer = document.querySelector("footer");
                        const t = (sel) => footer.querySelector(sel)?.textContent.trim() ?? null;
                        const box = (el) => {
                            const r = el.getBoundingClientRect();
                            return { left: Math.round(r.left), width: Math.round(r.width) };
                        };
                        return {
                            brand: nav.querySelector(".cm-brand-name")?.textContent.trim(),
                            mark: nav.querySelector(".cm-brand-mark")?.textContent.trim(),
                            markHidden: nav.querySelector(".cm-brand-mark")?.getAttribute("aria-hidden"),
                            brandHref: nav.querySelector(".cm-brand")?.getAttribute("href"),
                            navText: nav.textContent,
                            toggleLast: nav
                                .querySelector(".offcanvas-body")
                                .lastElementChild.classList.contains("cm-theme-toggle"),
                            footer: {
                                brand: t(".cm-footer-brand"),
                                line: t(".cm-footer-line"),
                                kanji: t(".cm-footer-kanji"),
                                copy: t(".cm-footer-copy"),
                                inContainer: footer.querySelector(".container-max .cm-footer-brand") !== null,
                            },
                            containers: [...document.querySelectorAll(".container-max")].map(box),
                            footerBand: box(footer),
                            navBand: box(nav),
                            view: document.documentElement.clientWidth,
                        };
                    })()`);
                    check(
                        "brand is Pika Cha + 抹茶, links to /, no Uji · Kyoto",
                        chrome.brand === "Pika Cha" &&
                            chrome.mark === "抹茶" &&
                            chrome.markHidden === "true" &&
                            chrome.brandHref === "/" &&
                            !chrome.navText.includes("Uji · Kyoto"),
                        `${chrome.brand} ${chrome.mark}`,
                    );
                    check(
                        "footer: wordmark, approved line, 一期一会, © 2026 PIKA CHA, inside .container-max",
                        chrome.footer.brand === "Pika Cha" &&
                            chrome.footer.line === FOOTER &&
                            chrome.footer.kanji === "一期一会" &&
                            chrome.footer.copy === "© 2026 PIKA CHA" &&
                            chrome.footer.inContainer,
                        JSON.stringify(chrome.footer),
                    );
                    const want = Math.min(width, 1920);
                    check(
                        `three .container-max boxes of ${want}px, centred; nav and footer bands full width`,
                        chrome.containers.length === 3 &&
                            chrome.containers.every(
                                (c) =>
                                    Math.abs(c.width - want) <= 1 &&
                                    Math.abs(c.left - (width - want) / 2) <= 1,
                            ) &&
                            chrome.navBand.width === chrome.view &&
                            chrome.footerBand.width === chrome.view,
                        JSON.stringify(chrome.containers),
                    );
                    check("theme toggle is last in the drawer body (ECA-33)", chrome.toggleLast);
                    const guestNav = await navList();
                    check(
                        "guest nav: Shop / Log in / Register",
                        same(guestNav, GUEST),
                        JSON.stringify(guestNav),
                    );
                    if (width >= 768) {
                        const heights = await page.run(
                            `[...document.querySelectorAll(".cm-nav .nav-link")].map((a) => Math.round(a.getBoundingClientRect().height))`,
                        );
                        check(
                            "nav links are at least 44px high",
                            heights.every((h) => h >= 44),
                            heights.join("/"),
                        );
                    }
                    await snap("guest");

                    // Empty submit: two field errors, no request (AC2).
                    let mark = calls("/users/login").length;
                    await submit();
                    const empty = await page.run(`({
                        errors: [...document.querySelectorAll(".cm-field-error")].map((e) => e.textContent.trim()),
                        invalid: document.querySelectorAll("[aria-invalid=true]").length,
                        alert: document.querySelectorAll("[role=alert]").length,
                    })`);
                    check(
                        "empty submit shows both field errors",
                        same(empty.errors, ["Enter your email.", "Enter your password."]) &&
                            empty.invalid === 2 &&
                            empty.alert === 0,
                        JSON.stringify(empty.errors),
                    );
                    check(
                        "empty submit sent no /users/login request",
                        calls("/users/login").length === mark,
                    );

                    // Wrong password: the browser sees 401 (AC2).
                    await openLogin();
                    mark = calls("/users/login").length;
                    const wrongDetailsMark = calls("/users/details").length;
                    await fill("email", shopper.email);
                    await fill("password", `wrong-${randomBytes(4).toString("hex")}`);
                    await submit();
                    await page.until(
                        `document.querySelector("[role=alert]")`,
                        "wrong-password banner",
                        8000,
                    );
                    const wrong = await page.run(`(() => {
                        const el = document.querySelector("[role=alert]");
                        const cs = getComputedStyle(el);
                        return { text: el.textContent.trim(), bg: cs.backgroundColor, color: cs.color,
                            email: document.querySelector("#login-email").value,
                            pwLength: document.querySelector("#login-password").value.length,
                            icon: !!el.querySelector(".bi-exclamation-circle") };
                    })()`);
                    check(
                        "browser saw 401 from /users/login",
                        same(statuses("/users/login", mark), [401]),
                        JSON.stringify(statuses("/users/login", mark)),
                    );
                    check(
                        "banner says Email or password is wrong.",
                        wrong.text === "Email or password is wrong.",
                        wrong.text,
                    );
                    check(
                        "banner fill and text are the error tokens",
                        wrong.bg === rgb(theme === "dark" ? "#ffdcd3" : "#a8321e") &&
                            wrong.color === rgb(theme === "dark" ? "#12201a" : "#fbf9f4") &&
                            wrong.icon,
                        `${wrong.bg} on ${wrong.color}`,
                    );
                    check(
                        "no token saved, still on /login, values kept, guest nav",
                        (await token()) === null &&
                            (await location()) === "/login" &&
                            wrong.email === shopper.email &&
                            wrong.pwLength > 0 &&
                            same(await navList(), GUEST),
                    );
                    check(
                        "no /users/details request after a wrong password",
                        calls("/users/details").length === wrongDetailsMark,
                    );
                    await snap("wrong");

                    // Unknown email: the browser sees 404, same banner (AC2).
                    await openLogin();
                    mark = calls("/users/login").length;
                    await fill("email", `nobody-${randomBytes(4).toString("hex")}@example.com`);
                    await fill("password", "abcdefgh");
                    await submit();
                    await page.until(
                        `document.querySelector("[role=alert]")`,
                        "unknown-email banner",
                        8000,
                    );
                    check(
                        "browser saw 404 from /users/login",
                        same(statuses("/users/login", mark), [404]),
                        JSON.stringify(statuses("/users/login", mark)),
                    );
                    check(
                        "banner is the same wrong-password text",
                        (await text("[role=alert]")) === "Email or password is wrong.",
                    );
                    check("no token saved", (await token()) === null);

                    // Email without "@": the server's own 400 text is shown.
                    mark = calls("/users/login").length;
                    await fill("email", "nope");
                    await submit();
                    await page.until(
                        `document.querySelector("[role=alert]")?.textContent.includes("Invalid")`,
                        "400 banner",
                        8000,
                    );
                    check(
                        "browser saw 400, banner shows the server text",
                        same(statuses("/users/login", mark), [400]) &&
                            (await text("[role=alert]")) === "Invalid email format",
                        await text("[role=alert]"),
                    );

                    // Shopper signs in (AC1).
                    const loginMark = calls("/users/login").length;
                    const detailsMark = calls("/users/details").length;
                    await signIn("shopper");
                    check(
                        "browser saw 200 from /users/login",
                        same(statuses("/users/login", loginMark), [200]),
                        JSON.stringify(statuses("/users/login", loginMark)),
                    );
                    check(
                        "browser saw 200 from /users/details",
                        same(statuses("/users/details", detailsMark), [200]),
                        JSON.stringify(statuses("/users/details", detailsMark)),
                    );
                    check("shopper lands on /", (await location()) === "/", await location());
                    check("token is saved", Boolean(await token()));
                    const me = await serverSays();
                    check(
                        "server says this token is the seeded shopper, isAdmin false",
                        me.status === 200 && me.email === shopper.email && me.isAdmin === false,
                        `status ${me.status}, isAdmin ${me.isAdmin}`,
                    );
                    check(
                        "shopper nav: Shop / Cart / Orders / Profile / Log out",
                        same(await navList(), SHOPPER),
                        JSON.stringify(await navList()),
                    );
                    check(
                        "theme toggle still last",
                        await page.run(
                            `document.querySelector("#main-nav .offcanvas-body").lastElementChild.classList.contains("cm-theme-toggle")`,
                        ),
                    );
                    await snap("shopper");

                    // Reload keeps the session (AC3).
                    const tokenBefore = await token();
                    const reloadMark = calls("/users/details").length;
                    await open("/");
                    check(
                        "reload: still on /, same token",
                        (await location()) === "/" && (await token()) === tokenBefore,
                    );
                    check("reload: shopper nav", same(await navList(), SHOPPER));
                    check(
                        "reload: browser got 200 from /users/details",
                        same(statuses("/users/details", reloadMark), [200]),
                        JSON.stringify(statuses("/users/details", reloadMark)),
                    );

                    // Log out (AC4).
                    await logOut();
                    check(
                        "log out: on /login, token null, guest nav",
                        (await location()) === "/login" &&
                            (await token()) === null &&
                            same(await navList(), GUEST),
                        await location(),
                    );

                    // Guests cannot open /admin.
                    await open("/admin");
                    check(
                        "guest on /admin lands on /login",
                        (await location()) === "/login",
                        await location(),
                    );

                    // Admin signs in (AC1, AC6).
                    const admin = seedLogin("admin");
                    await signIn("admin");
                    check(
                        "admin lands on /dashboard with h1 Products",
                        (await location()) === "/dashboard" &&
                            (await text("main h1")) === "Products",
                        `${await location()} ${await text("main h1")}`,
                    );
                    const adminMe = await serverSays();
                    check(
                        "server says this token is the seeded admin, isAdmin true",
                        adminMe.status === 200 &&
                            adminMe.email === admin.email &&
                            adminMe.isAdmin === true,
                        `status ${adminMe.status}, isAdmin ${adminMe.isAdmin}`,
                    );
                    check(
                        "admin nav: Shop / Dashboard / Profile / Log out",
                        same(await navList(), ADMIN),
                        JSON.stringify(await navList()),
                    );
                    await snap("admin");
                    const adminToken = await token();
                    await open("/dashboard");
                    check(
                        "reload on /dashboard: stays, same token, admin nav",
                        (await location()) === "/dashboard" &&
                            (await token()) === adminToken &&
                            same(await navList(), ADMIN) &&
                            (await text("main h1")) === "Products",
                    );
                    // ECA-34 AC1: /admin is a redirect to /dashboard for the admin.
                    await open("/admin");
                    check(
                        "admin typing /admin ends on /dashboard (h1 Products)",
                        (await location()) === "/dashboard" &&
                            (await text("main h1")) === "Products",
                        `${await location()} ${await text("main h1")}`,
                    );
                    await logOut();
                    check(
                        "admin log out: on /login, token null, guest nav",
                        (await location()) === "/login" &&
                            (await token()) === null &&
                            same(await navList(), GUEST),
                    );

                    // A shopper cannot open /admin.
                    await signIn("shopper");
                    await open("/admin");
                    check(
                        "shopper on /admin lands on /",
                        (await location()) === "/",
                        await location(),
                    );

                    // A logged-in shopper cannot open /login or /register (ECA-31 AC2, AC6).
                    const shopperToken = await token();
                    for (const path of ["/login", "/register"]) {
                        await open(path);
                        check(
                            `shopper on ${path} lands on / (h1 MATCHA), same token, shopper nav`,
                            (await location()) === "/" &&
                                (await text("main h1")) === "MATCHA" &&
                                (await token()) === shopperToken &&
                                same(await navList(), SHOPPER),
                            `${await location()} ${await text("main h1")}`,
                        );
                        const still = await serverSays();
                        check(
                            `server still says shopper after ${path}: 200, isAdmin false`,
                            still.status === 200 &&
                                still.email === shopper.email &&
                                still.isAdmin === false,
                            `status ${still.status}, isAdmin ${still.isAdmin}`,
                        );
                    }
                    await open("/login?registered=1");
                    check(
                        "shopper on /login?registered=1 lands on / with no notice",
                        (await location()) === "/" &&
                            (await page.run(
                                `document.querySelectorAll("[role=status]").length`,
                            )) === 0,
                        await location(),
                    );
                    await snap("guard-shopper");
                    await logOut();

                    // Guests still open both pages (ECA-31 AC4).
                    await open("/register");
                    check(
                        "guest opens /register: no redirect, h1 Register, form, token null",
                        (await location()) === "/register" &&
                            (await text("main h1")) === "Register" &&
                            (await page.run(`document.querySelectorAll("main form").length`)) ===
                                1 &&
                            (await token()) === null,
                        `${await location()} ${await text("main h1")}`,
                    );
                    await openLogin();
                    check(
                        "guest opens /login: no redirect, h1 Log in, form, token null",
                        (await location()) === "/login" &&
                            (await text("main h1")) === "Log in" &&
                            (await token()) === null,
                        `${await location()} ${await text("main h1")}`,
                    );

                    // A logged-in admin cannot open /login or /register (ECA-31 AC3, AC7).
                    await signIn("admin");
                    const adminKept = await token();
                    for (const path of ["/login", "/register"]) {
                        await open(path);
                        check(
                            `admin on ${path} lands on /dashboard (h1 Products), same token, admin nav`,
                            (await location()) === "/dashboard" &&
                                (await text("main h1")) === "Products" &&
                                (await token()) === adminKept &&
                                same(await navList(), ADMIN),
                            `${await location()} ${await text("main h1")}`,
                        );
                        const still = await serverSays();
                        check(
                            `server still says admin after ${path}: 200, isAdmin true`,
                            still.status === 200 &&
                                still.email === admin.email &&
                                still.isAdmin === true,
                            `status ${still.status}, isAdmin ${still.isAdmin}`,
                        );
                    }
                    await logOut();

                    // After Register: success notice (AC5).
                    await openLogin("/login?registered=1");
                    const notice = await page.run(`(() => {
                        const el = document.querySelector("[role=status]");
                        const cs = getComputedStyle(el);
                        return { text: el?.textContent.trim(), bg: cs.backgroundColor, color: cs.color,
                            state: document.querySelector("[data-state]")?.dataset.state ?? null,
                            icon: !!el?.querySelector(".bi-check-circle"),
                            alerts: document.querySelectorAll("[role=alert]").length };
                    })()`);
                    check(
                        "notice text is the Figma copy, data-state is registered",
                        notice.text === "Account created. Log in to continue." &&
                            notice.state === "registered" &&
                            notice.alerts === 0 &&
                            notice.icon,
                        notice.text,
                    );
                    check(
                        "notice fill and text differ from the error banner",
                        notice.bg === rgb(theme === "dark" ? "#8cc04a" : "#7db53c") &&
                            notice.color === rgb("#1e3522") &&
                            notice.bg !== wrong.bg &&
                            notice.color !== wrong.color,
                        `${notice.bg} on ${notice.color}`,
                    );
                    await snap("after-register");
                }
                checks.push({
                    check: "no console errors",
                    ok: page.consoleErrors.length === 0,
                    detail: page.consoleErrors.slice(0, 3).join(" | ") || "none",
                });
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
                    // ECA-33: below 768px the switch lives in the drawer: open it first and measure there.
                    const phone = width < 768;
                    if (phone) {
                        await page.run(`document.querySelector(".navbar-toggler").click()`);
                        await page.until(
                            `document.querySelector("#main-nav.show:not(.showing)")`,
                            "the drawer to open",
                            5000,
                        );
                    }
                    const box = await page.run(`(() => {
                        const t = document.querySelector(".cm-theme-toggle").getBoundingClientRect();
                        const scope = ${phone} ? "#main-nav" : ".cm-nav";
                        const others = [...document.querySelectorAll(scope + " a, " + scope + " button")]
                            .filter((el) => !el.classList.contains("cm-theme-toggle"))
                            .map((el) => el.getBoundingClientRect())
                            .filter((r) => r.width > 0 && r.height > 0);
                        return {
                            count: document.querySelectorAll(".cm-theme-toggle").length,
                            width: t.width,
                            height: t.height,
                            right: Math.round(t.right),
                            otherRight: Math.round(Math.max(0, ...others.map((r) => r.right))),
                            // Phone: the switch is below the last link, inside the open drawer.
                            below: t.top >= Math.max(0, ...others.map((r) => r.bottom)) - 1,
                            inDrawer: !!document.querySelector("#main-nav .cm-theme-toggle"),
                            viewport: document.documentElement.clientWidth,
                        };
                    })()`);
                    check(`${path}: one toggle`, box.count === 1, `${box.count}`);
                    check(
                        phone
                            ? `${path}: toggle is the last item of the open drawer, under the links`
                            : `${path}: toggle is the rightmost nav item`,
                        phone ? box.below && box.inDrawer : box.right >= box.otherRight,
                        `toggle right ${box.right}, others ${box.otherRight}, below ${box.below}, viewport ${box.viewport}`,
                    );
                    check(
                        `${path}: hit area is at least 44x44`,
                        // The drawer can sit at a sub-pixel x for a frame after it opens: round before comparing.
                        Math.round(box.width) >= 44 && Math.round(box.height) >= 44,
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
                    heroWord: await css(".hero-band h1", "color"),
                    heroTagline: await css(".hero-band .cm-hero-tagline", "color"),
                    footer: await css("footer.cm-footer", "backgroundColor"),
                };
                check("dark: body is #255b35", dark.body === rgb("#255b35"), dark.body);
                check("dark: nav is #255b35", dark.nav === rgb("#255b35"), dark.nav);
                check("dark: hero panel is #e289b3", dark.hero === rgb("#e289b3"), dark.hero);
                check(
                    "dark: hero word is #345c36",
                    dark.heroWord === rgb("#345c36"),
                    dark.heroWord,
                );
                check(
                    "dark: hero tagline is #1e3522",
                    dark.heroTagline === rgb("#1e3522"),
                    dark.heroTagline,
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
    nav: {
        about: "Mobile nav (ECA-33). 390: the bar is 64px with the brand at the left, a cart icon + count (shoppers only, equals GET /cart/get-cart totalQuantity, no pill at 0) and the 44x44 menu button at (326,10); no link text and no theme switch in the bar; guests and admins get the menu button only; same bar on /, /cart, /login, /dashboard and /nope. The menu button opens a 310px full-height drawer from the right with a 40% Primary Deep backdrop, focus inside, body scroll locked; the drawer's close button has the same rect as the menu button; links SHOP / CART / ORDERS / PROFILE / LOG OUT (shopper), SHOP / DASHBOARD (PRODUCTS / ORDERS / USERS nested under it) / PROFILE / LOG OUT (admin), SHOP / LOG IN / REGISTER (guest) at x=108, 80px pitch, theme switch 44x44 at x=104; a real tap outside, Escape and the close button each close it, remove the backdrop, unlock the body and return focus to the menu button; a link tap and Log out close it by route change. 1440: no menu button or cart icon visible, the drawer element is static, the theme switch is the rightmost 44x44 item; light and dark.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (value) => JSON.stringify(value);
            const mark = randomBytes(3).toString("hex");
            const JSON_HEADERS = { "Content-Type": "application/json" };
            const phone = width < 768;
            const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;
            const rgb = (hex) =>
                `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            const LINKS = {
                guest: ["SHOP", "LOG IN", "REGISTER"],
                shopper: ["SHOP", "CART", "ORDERS", "PROFILE", "LOG OUT"],
                admin: ["SHOP", "DASHBOARD", "PROFILE", "LOG OUT"],
            };
            const as = (token) => ({ ...JSON_HEADERS, Authorization: `Bearer ${token}` });
            const loginToken = async (credentials) => {
                const res = await fetch(`${base}/users/login`, {
                    method: "POST",
                    headers: JSON_HEADERS,
                    body: JSON.stringify(credentials),
                });
                return { status: res.status, token: (await res.json()).access };
            };
            const register = async (label) => {
                const credentials = {
                    email: `verify-nav-${label}-${mark}@example.com`,
                    password: randomBytes(6).toString("hex"),
                };
                const res = await fetch(`${base}/users/register`, {
                    method: "POST",
                    headers: JSON_HEADERS,
                    body: JSON.stringify({
                        firstName: "Verify",
                        lastName: "Nav",
                        mobileNo: "09123456789",
                        ...credentials,
                    }),
                });
                return { status: res.status, ...credentials };
            };
            const open = async (path) => {
                await page.navigate(at(path));
                await page.waitFor(".cm-nav", 15000);
                await settle(page);
            };
            // Real pointer and key events (CDP), so Bootstrap's own handlers run as for a user.
            const tap = async (x, y) => {
                await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                for (const type of ["mousePressed", "mouseReleased"])
                    await page.send("Input.dispatchMouseEvent", {
                        type,
                        x,
                        y,
                        button: "left",
                        clickCount: 1,
                    });
                await sleep(100);
            };
            const press = async (key, code, vk) => {
                for (const type of ["rawKeyDown", "keyUp"])
                    await page.send("Input.dispatchKeyEvent", {
                        type,
                        key,
                        code,
                        windowsVirtualKeyCode: vk,
                    });
            };
            const rectOf = (selector) =>
                page.run(`(() => {
                    const el = document.querySelector(${q(selector)});
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
                })()`);
            const waitOpen = () =>
                page.until(
                    `document.querySelector("#main-nav.show:not(.showing)")`,
                    "the drawer to open",
                    5000,
                );
            const waitClosed = () =>
                page.until(
                    `!document.querySelector("#main-nav.show, #main-nav.showing, #main-nav.hiding, .offcanvas-backdrop")`,
                    "the drawer to close",
                    5000,
                );
            const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2];
            const openDrawer = async () => {
                const r = await rectOf(".navbar-toggler");
                await tap(...centre(r));
                await waitOpen();
                await sleep(100);
            };
            // What a user sees in the bar: only boxes that are displayed, visible and on screen.
            const bar = () =>
                page.run(`(() => {
                    const shown = (el) => {
                        const cs = getComputedStyle(el);
                        const r = el.getBoundingClientRect();
                        return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0 && r.left < innerWidth && r.right > 0;
                    };
                    const box = (el) => {
                        const r = el.getBoundingClientRect();
                        return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
                    };
                    const nav = document.querySelector(".cm-nav");
                    const brand = nav.querySelector(".cm-brand");
                    const cart = nav.querySelector(".cm-cart-link");
                    const menu = nav.querySelector(".navbar-toggler");
                    const toggle = nav.querySelector(".cm-theme-toggle");
                    return {
                        nav: box(nav),
                        brand: box(brand),
                        cart: cart && shown(cart) ? { ...box(cart), text: cart.textContent.trim(), label: cart.getAttribute("aria-label"), pill: !!cart.querySelector(".cm-cart-count"), icon: !!cart.querySelector("i.bi-cart") } : null,
                        cartInDom: !!cart,
                        menu: shown(menu) ? { ...box(menu), label: menu.getAttribute("aria-label") } : null,
                        links: [...nav.querySelectorAll(".nav-link")].filter(shown).length,
                        toggle: shown(toggle),
                        drawerPosition: getComputedStyle(nav.querySelector("#main-nav")).position,
                        scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    };
                })()`);
            const barOk = (b, role, count) => {
                const wanted = [];
                if (!near(b.nav.h, 64, 1)) wanted.push(`bar height ${b.nav.h}`);
                if (
                    !b.menu ||
                    !(
                        near(b.menu.x, 326) &&
                        near(b.menu.y, 10) &&
                        near(b.menu.w, 44) &&
                        near(b.menu.h, 44)
                    )
                )
                    wanted.push(`menu ${JSON.stringify(b.menu)}`);
                if (!near(b.brand.x, 20, 1)) wanted.push(`brand x ${b.brand.x}`);
                if (b.links !== 0) wanted.push(`${b.links} link(s) visible in the bar`);
                if (b.toggle) wanted.push("theme switch visible in the bar");
                if (b.scroll > 0) wanted.push(`sideways scroll ${b.scroll}`);
                if (role === "shopper") {
                    const c = b.cart;
                    if (!c) wanted.push("no cart icon");
                    else {
                        if (!(c.x >= b.brand.r && c.r <= b.menu.x && b.menu.x - c.r <= 16))
                            wanted.push(
                                `cart ${c.x}..${c.r} vs brand ${b.brand.r} / menu ${b.menu.x}`,
                            );
                        if (c.label !== "Cart" || !c.icon) wanted.push(`cart name ${c.label}`);
                        if (c.h < 44) wanted.push(`cart hit ${c.w}x${c.h}`);
                        if (count > 0 ? c.text !== String(count) : c.pill)
                            wanted.push(`cart text "${c.text}", pill ${c.pill}, want ${count}`);
                    }
                } else if (b.cart || b.cartInDom) wanted.push("cart icon present");
                return wanted;
            };

            let product;
            const adminAuth = await loginToken(seedLogin("admin"));
            const adminCall = (method, path, body) =>
                fetch(`${base}${path}`, {
                    method,
                    headers: as(adminAuth.token),
                    body: body ? JSON.stringify(body) : undefined,
                });

            try {
                const made = await adminCall("POST", "/products", {
                    name: `Verify Nav Tin ${mark}`,
                    description: `Verify nav description ${mark}`,
                    price: 12.5,
                });
                product = await made.json();
                checks.push({
                    check: "admin API: the test product is created (201)",
                    ok: made.status === 201,
                    detail: `status ${made.status}`,
                });
                // Shopper A: three tins in the cart. Shopper B: no cart at all (404).
                const A = await register("a");
                const B = await register("b");
                checks.push({
                    check: "API: two fresh shoppers are registered (201)",
                    ok: A.status === 201 && B.status === 201,
                    detail: `${A.status}, ${B.status}`,
                });
                const tokenA = (await loginToken(A)).token;
                const tokenB = (await loginToken(B)).token;
                const add = await fetch(`${base}/cart/add-to-cart`, {
                    method: "POST",
                    headers: as(tokenA),
                    body: JSON.stringify({ productId: product._id, quantity: 3, subtotal: 37.5 }),
                });
                const got = await fetch(`${base}/cart/get-cart`, { headers: as(tokenA) });
                const gotBody = await got.json();
                const total = (gotBody.cart?.cartItems ?? []).reduce((n, i) => n + i.quantity, 0);
                checks.push({
                    check: "API: POST /cart/add-to-cart is 201 and GET /cart/get-cart (200) holds 3 tins",
                    ok: add.status === 201 && got.status === 200 && total === 3,
                    detail: `add ${add.status}, get ${got.status}, total ${total}`,
                });
                const gotB = await fetch(`${base}/cart/get-cart`, { headers: as(tokenB) });
                checks.push({
                    check: "API: shopper B has no cart (GET /cart/get-cart 404)",
                    ok: gotB.status === 404,
                    detail: `status ${gotB.status}`,
                });

                const roles = [
                    ["guest", null],
                    ["shopper", tokenA],
                    ["admin", adminAuth.token],
                ];

                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const suffix = theme === "dark" ? "-dark" : "";
                    const snap = async (name) =>
                        screenshots.push(await shot(`${name}-${width}${suffix}`));
                    const signAs = async (token) => {
                        await page.navigate(BASE);
                        await page.run(
                            `localStorage.clear(); localStorage.setItem("theme", ${q(theme)})` +
                                (token ? `; localStorage.setItem("token", ${q(token)})` : ""),
                        );
                    };

                    for (const [role, token] of roles) {
                        await signAs(token);
                        await open("/");
                        const b = await bar();
                        const home = await page.run(`location.pathname`);
                        const names = (
                            await page.run(
                                `[...document.querySelectorAll("#main-nav .navbar-nav > *")].map((el) => el.classList.contains("cm-dash") ? "DASHBOARD" : el.textContent.trim().toUpperCase())`,
                            )
                        ).map((t) => t.replace(/\d+$/, ""));

                        if (phone) {
                            // AC1, AC5, AC8: the closed bar.
                            const want = role === "shopper" ? 3 : 0;
                            const gaps = barOk(b, role, want);
                            check(
                                `${role} closed bar: 64px, brand left, menu button 44x44 at (326,10), no link text, no theme switch${role === "shopper" ? ", cart icon + 3 beside the menu button (gap <= 16)" : ", no cart icon"}`,
                                gaps.length === 0,
                                gaps.length
                                    ? gaps.join("; ")
                                    : JSON.stringify({ menu: b.menu, cart: b.cart }),
                            );
                            if (role === "shopper") {
                                const page3 = await page.run(`fetch(${q(base)} + "/cart/get-cart", {
                                    headers: { Authorization: "Bearer " + localStorage.getItem("token") },
                                }).then(async (r) => (await r.json()).cart.cartItems.reduce((n, i) => n + i.quantity, 0))`);
                                check(
                                    "the pill equals the page's own GET /cart/get-cart total (3)",
                                    page3 === 3 && b.cart?.text === "3",
                                    `server ${page3}, pill ${b.cart?.text}`,
                                );
                            }
                            await snap(`nav-closed-${role}`);

                            // AC2, AC6: open with a real tap on the menu button.
                            const closedMenu = await rectOf(".navbar-toggler");
                            await openDrawer();
                            const d = await rectOf("#main-nav");
                            const open1 = await page.run(`(() => {
                                const drawer = document.querySelector("#main-nav");
                                const back = document.querySelector(".offcanvas-backdrop");
                                const bs = back && getComputedStyle(back);
                                const rects = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
                                const textX = (el) => {
                                    const range = document.createRange();
                                    range.selectNodeContents(el.firstChild);
                                    return range.getBoundingClientRect().x;
                                };
                                // The admin's DASHBOARD item is a label with Products / Orders / Users nested under it (ECA-34):
                                // the label is the link row; \`extra\` is the height of the nested list below it.
                                const links = [...drawer.querySelectorAll(".navbar-nav > *")].map((item) => {
                                    const dash = item.classList.contains("cm-dash");
                                    const el = dash ? item.querySelector(".cm-dash-label") : item;
                                    const r = el.getBoundingClientRect();
                                    return { text: el.firstChild.textContent.trim().toUpperCase(), x: textX(el), y: r.y, h: r.height, upper: getComputedStyle(el).textTransform, extra: dash ? item.getBoundingClientRect().height - r.height : 0 };
                                });
                                const nested = [...drawer.querySelectorAll(".cm-dash-link")].map((a) => ({ text: a.textContent.trim().toUpperCase(), x: textX(a), w: a.getBoundingClientRect().width, h: a.getBoundingClientRect().height, upper: getComputedStyle(a).textTransform, current: a.getAttribute("aria-current") }));
                                return {
                                    bg: bs?.backgroundColor ?? null,
                                    opacity: bs ? Number(bs.opacity) : null,
                                    focusInside: drawer.contains(document.activeElement),
                                    locked: getComputedStyle(document.body).overflow === "hidden",
                                    surface: getComputedStyle(drawer).backgroundColor,
                                    height: innerHeight,
                                    close: rects(drawer.querySelector("[data-bs-dismiss]")),
                                    closeLabel: drawer.querySelector("[data-bs-dismiss]").getAttribute("aria-label"),
                                    toggle: rects(drawer.querySelector(".cm-theme-toggle")),
                                    links,
                                    nested,
                                    countHidden: [...drawer.querySelectorAll(".cm-cart-count")].every((el) => getComputedStyle(el).display === "none"),
                                    pageLeft: 80,
                                };
                            })()`);
                            const tokens =
                                theme === "dark"
                                    ? { primaryDeep: "#a9d46e", surface: "#326e43" }
                                    : { primaryDeep: "#1e3522", surface: "#fbf9f4" };
                            check(
                                `${role} drawer: right side, x 80..390 (310 wide), full height ${open1.height}px`,
                                near(d.x, 80) &&
                                    near(d.r, 390) &&
                                    near(d.y, 0) &&
                                    near(d.h, open1.height),
                                JSON.stringify(d),
                            );
                            check(
                                `${role} drawer: Surface background, backdrop = Primary Deep at opacity 0.4, focus inside, body scroll locked`,
                                open1.surface === rgb(tokens.surface) &&
                                    open1.bg === rgb(tokens.primaryDeep) &&
                                    open1.opacity === 0.4 &&
                                    open1.focusInside &&
                                    open1.locked,
                                JSON.stringify({
                                    surface: open1.surface,
                                    bg: open1.bg,
                                    opacity: open1.opacity,
                                    focus: open1.focusInside,
                                    locked: open1.locked,
                                }),
                            );
                            check(
                                `${role} drawer: close button "Close menu" has the navbar button's rect (326,10,44,44)`,
                                open1.closeLabel === "Close menu" &&
                                    near(open1.close.x, closedMenu.x, 0.01) &&
                                    near(open1.close.y, closedMenu.y, 0.01) &&
                                    near(open1.close.w, 44) &&
                                    near(open1.close.h, 44),
                                JSON.stringify({ close: open1.close, navbar: closedMenu }),
                            );
                            const texts = open1.links.map((l) => l.text.replace(/\d+$/, ""));
                            const pitches = open1.links
                                .slice(1)
                                .map((l, i) => l.y - open1.links[i].y - open1.links[i].extra);
                            check(
                                `${role} drawer links ${LINKS[role].join(" / ")}: text at x=108, 80px pitch, boxes 80px high, label type`,
                                same(texts, LINKS[role]) &&
                                    open1.links.every(
                                        (l) =>
                                            near(l.x, 108, 1.5) &&
                                            near(l.h, 80, 1) &&
                                            l.upper === "uppercase",
                                    ) &&
                                    pitches.every((p) => near(p, 80, 1)),
                                JSON.stringify({ texts, x: open1.links.map((l) => l.x), pitches }),
                            );
                            if (role === "admin") {
                                // ECA-34 AC8 / frame "drawer open": Products, Orders, Users nested under DASHBOARD.
                                check(
                                    "admin drawer: DASHBOARD is a label with PRODUCTS / ORDERS / USERS under it (x=128, 44px+ rows, label type; none current on Home)",
                                    same(
                                        open1.nested.map((n) => n.text),
                                        ["PRODUCTS", "ORDERS", "USERS"],
                                    ) &&
                                        open1.nested.every(
                                            (n) =>
                                                near(n.x, 128, 1.5) &&
                                                n.h >= 44 &&
                                                n.upper === "uppercase",
                                        ) &&
                                        open1.nested.every((n) => n.current === null),
                                    JSON.stringify(open1.nested),
                                );
                            }
                            check(
                                `${role} drawer: theme switch 44x44 at x=104, below the links; the bar's pill is the only count`,
                                near(open1.toggle.x, 104, 1) &&
                                    near(open1.toggle.w, 44) &&
                                    near(open1.toggle.h, 44) &&
                                    open1.toggle.y > open1.links.at(-1).y + 79 &&
                                    open1.countHidden,
                                JSON.stringify(open1.toggle),
                            );
                            await snap(`nav-drawer-${role}`);

                            // AC2, AC7: three ways out, each with focus back and the page unlocked.
                            const closers = [
                                ["a tap outside the drawer (20,400)", () => tap(20, 400)],
                                ["Escape", () => press("Escape", "Escape", 27)],
                                [
                                    "the drawer's menu button",
                                    async () =>
                                        tap(...centre(await rectOf("#main-nav [data-bs-dismiss]"))),
                                ],
                            ];
                            for (const [label, act] of closers) {
                                if (label !== closers[0][0]) await openDrawer();
                                await act();
                                await waitClosed();
                                await sleep(150);
                                const after = await page.run(`({
                                    focus: document.activeElement === document.querySelector(".navbar-toggler"),
                                    locked: getComputedStyle(document.body).overflow === "hidden",
                                    padding: document.body.style.paddingRight || "",
                                    backdrops: document.querySelectorAll(".offcanvas-backdrop").length,
                                    shown: document.querySelector("#main-nav").classList.contains("show"),
                                    path: location.pathname,
                                })`);
                                check(
                                    `${role} closes on ${label}: .show and the backdrop gone, body unlocked, focus on the menu button, same page`,
                                    !after.shown &&
                                        after.backdrops === 0 &&
                                        !after.locked &&
                                        (after.padding === "" || after.padding === "0px") &&
                                        after.focus &&
                                        after.path === home,
                                    JSON.stringify(after),
                                );
                            }

                            // Link tap and Log out close the drawer by route change.
                            if (role !== "guest") {
                                await openDrawer();
                                // Both roles tap ORDERS: the shopper's own link (/orders), the admin's nested under
                                // DASHBOARD (the label itself goes nowhere).
                                const target = "ORDERS";
                                const linkRect = await page.run(`(() => {
                                    const el = [...document.querySelectorAll("#main-nav .nav-link")].find((a) => a.firstChild.textContent.trim().toUpperCase() === ${q(target)});
                                    const r = el.getBoundingClientRect();
                                    return { x: r.x, y: r.y, w: r.width, h: r.height };
                                })()`);
                                await tap(...centre(linkRect));
                                await page.until(
                                    `location.pathname === ${q(role === "shopper" ? "/orders" : "/dashboard")}`,
                                    `${target} to open`,
                                    8000,
                                );
                                await waitClosed();
                                check(
                                    `${role}: a tap on ${target} goes there and the drawer is closed, body unlocked`,
                                    await page.run(
                                        `getComputedStyle(document.body).overflow !== "hidden"`,
                                    ),
                                );
                                await openDrawer();
                                const out = await page.run(`(() => {
                                    const el = document.querySelector("#main-nav button.nav-link:not(.cm-dash-button)");
                                    const r = el.getBoundingClientRect();
                                    return { x: r.x, y: r.y, w: r.width, h: r.height };
                                })()`);
                                await tap(...centre(out));
                                await page.until(
                                    `location.pathname === "/login"`,
                                    "Log out to reach /login",
                                    8000,
                                );
                                await waitClosed();
                                check(
                                    `${role}: LOG OUT lands on /login, the drawer is closed, no token`,
                                    (await page.run(`localStorage.getItem("token")`)) === null,
                                );
                            }
                        } else {
                            // AC4: desktop. No phone parts visible, the drawer is an inline row.
                            const pieces = await page.run(`(() => {
                                const shown = (el) => { const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== "none" && r.width > 0; };
                                const nav = document.querySelector(".cm-nav");
                                const t = nav.querySelector(".cm-theme-toggle").getBoundingClientRect();
                                const others = [...nav.querySelectorAll("a, button")].filter((el) => !el.classList.contains("cm-theme-toggle") && shown(el)).map((el) => el.getBoundingClientRect());
                                return {
                                    menu: [...nav.querySelectorAll(".cm-menu-btn")].some(shown),
                                    cart: [...nav.querySelectorAll(".cm-cart-link")].some(shown),
                                    closeHeader: [...nav.querySelectorAll(".offcanvas-header")].some(shown),
                                    backdrop: document.querySelectorAll(".offcanvas-backdrop").length,
                                    t: { w: t.width, h: t.height, r: t.right },
                                    otherRight: Math.max(0, ...others.map((r) => r.right)),
                                    heights: [...nav.querySelectorAll(".nav-link")].filter(shown).map((a) => Math.round(a.getBoundingClientRect().height)),
                                    count: document.querySelectorAll(".cm-theme-toggle").length,
                                };
                            })()`);
                            check(
                                `${role} (desktop): no menu button, cart icon, drawer header or backdrop; drawer is position ${b.drawerPosition}; links ${LINKS[role].join(" / ")}`,
                                !pieces.menu &&
                                    !pieces.cart &&
                                    !pieces.closeHeader &&
                                    pieces.backdrop === 0 &&
                                    b.drawerPosition === "static" &&
                                    same(names, LINKS[role]),
                                JSON.stringify({ pieces, names }),
                            );
                            check(
                                `${role} (desktop): the theme switch is the one rightmost 44x44 item; links 44px+ high`,
                                pieces.count === 1 &&
                                    pieces.t.r >= pieces.otherRight &&
                                    near(pieces.t.w, 44) &&
                                    near(pieces.t.h, 44) &&
                                    pieces.heights.every((h) => h >= 44),
                                JSON.stringify(pieces),
                            );
                            await snap(`nav-closed-${role}`);
                        }
                    }

                    // Shopper B: an empty cart shows the icon and no pill (390).
                    if (phone) {
                        await signAs(tokenB);
                        await open("/");
                        const b = await bar();
                        const gaps = barOk(b, "shopper", 0);
                        check(
                            "shopper with no cart (404): cart icon, no pill",
                            gaps.length === 0,
                            gaps.length ? gaps.join("; ") : JSON.stringify(b.cart),
                        );
                        await snap("nav-closed-shopper-empty");

                        // AC8: the same bar on every route.
                        const stops = [
                            ["guest", null, ["/", "/login", "/nope"]],
                            ["shopper", tokenA, ["/", "/cart", "/nope"]],
                            ["admin", adminAuth.token, ["/", "/dashboard", "/nope"]],
                        ];
                        for (const [role, token, paths] of stops) {
                            await signAs(token);
                            const seen = [];
                            for (const path of paths) {
                                await open(path);
                                const bb = await bar();
                                const gaps = barOk(bb, role, role === "shopper" ? 3 : 0);
                                seen.push({ path: await page.run(`location.pathname`), gaps });
                            }
                            check(
                                `${role}: the same bar on ${paths.join(", ")}`,
                                seen.every((x) => x.gaps.length === 0),
                                JSON.stringify(seen),
                            );
                        }
                    }
                }

                checks.push({
                    check: "no console errors during the flow",
                    ok: page.consoleErrors.length === 0,
                    detail: `${page.consoleErrors.length}`,
                });
                return { width, ok: checks.every((x) => x.ok), checks, screenshots };
            } finally {
                if (product?._id) await adminCall("PATCH", `/products/${product._id}/archive`);
                net.close();
                await page.run(`localStorage.clear()`).catch(() => {});
            }
        },
    },
    cart: {
        about: "Add to cart against the local server: a unique product is made with the admin API; guest keeps the Log in block; the seed admin sees no stepper or Cart link and POST /cart/add-to-cart is 403; a FRESH registered shopper (own cart per theme) logs in through the form, GET /cart/get-cart is 404 before the first add, the stepper stops at 1, ADD TO CART sends an integer quantity and subtotal = quantity x price (to cents), the banner reads `Added <n> × <name> to your cart.`, VIEW CART links to /cart (8:4 row at 1440, stacked full width at 390), the nav badge shows the total quantity (2, then 3 after adding 1 more) and survives a reload; light and dark. Cart page (ECA-19): the fresh shopper opens /cart with no cart (GET /cart/get-cart 404 in the API and the browser) and sees exactly the two approved empty lines and KEEP SHOPPING, no summary, no alert; after adding two products and a third whose product request is failed in the browser (CDP Fetch), every row (TinImage, name, `$x.xx each`, quantity, subtotal) equals GET /cart/get-cart + GET /products/:id, that row is `Couldn't load this item`, one GET /products/:id per product, ORDER SUMMARY Items = total quantity, summary right of the items at 1440 and under them at 390 and 800, hit areas 44px+, theme colours; a guest on /cart goes to /login, the seed admin to /dashboard with no /cart/* request and a 403 from the API. Change quantity (ECA-20): update-cart-quantity answers 400/404 with the server's text for 0, 1.5, -1, a bad id and a product not in the cart, and 403 for the admin; a click on + holds the PATCH with CDP Fetch (second connection) and every stepper button is disabled while B still shows 1; after the answer the row quantity, row subtotal, TOTAL, Items and the nav badge equal GET /cart/get-cart, one PATCH with { productId, newQuantity: 2 }, other lines unchanged; - goes back to 1 and is then disabled (no PATCH on a click); a line removed through the API makes + show the server's 404 text under that row with the old quantity and badge. Row subtotal (ECA-21): every priced row shows usd(quantity x GET /products/:id price) == GET /cart/get-cart subtotal after the adds, after + (B x2) and after - (B x1), in $ with thousands separators and 2 decimals, computed tabular-nums and the Text colour, one right-aligned line on the stepper's line to its right with no sideways scroll; shots cart-subtotal and cart-subtotal-changed. Order total (ECA-22): GET /cart/get-cart totalPrice == the sum of cartItems[].subtotal to the cent; TOTAL on the page == usd(totalPrice) == the sum of the DOM row subtotals, Items = total quantity; $ format, tabular-nums, Text colour, Border rule above the row, label and amount on one row; summary right of the items at 1440 and under them at 390; after + (B x2) TOTAL == the new totalPrice == first TOTAL + one B price and did not move while the PATCH was paused; after - it is back to the first value; after the 404 it is unchanged; shots cart-total and cart-total-changed. Remove (ECA-23): remove-from-cart answers 400 `Invalid product ID`, 404 `Item not found in cart` and 403 for the admin; B is added back and every row has a REMOVE button named `Remove <name>` (`Remove Couldn't load this item` for that line), right of the subtotal at 1440 and under the stepper at 390, 44px+, underlined, uppercase, Text Muted token; that line is removed with the PATCH held (every REMOVE and stepper button disabled, TOTAL and badge unchanged, a second click sends no second PATCH, no GET /cart/get-cart before the answer), then gone from the page and GET /cart/get-cart with TOTAL == usd(PATCH updatedCart.totalPrice) == usd(GET totalPrice) == the sum of the DOM row subtotals; B is removed next (green banner `<name> removed from your cart.`, one row left, focus on the banner); A, the last line, shows `Nothing in the bowl yet` and `Your cart is empty.` in place (window marker and navigation count unchanged, no summary, no badge, GET /cart/get-cart 200 with cartItems [] and totalPrice 0), still empty after a reload; shots cart-remove, cart-removed and cart-removed-empty. Clear cart (ECA-24): clear-cart answers 403 for the admin and 404 `No items in cart.` for an empty cart; with A x2 and B x1 in the cart (3 tins, 2 lines) the summary has a CLEAR CART text button (44px+, uppercase, Text Muted) that opens a dialog (role dialog, aria-modal, title `Clear your cart?`, `This removes all 3 items.`, KEEP ITEMS + CLEAR CART, 40% Primary Deep scrim, Surface card, focus on KEEP ITEMS, body scroll locked; 480px right aligned at 1440, side by side at 390); Esc and KEEP ITEMS close it with focus back on CLEAR CART and send no PUT (GET /cart/get-cart still 2 lines, quantity 3, badge 3); confirm with the PUT held disables both dialog buttons and a second click sends no second PUT; exactly one PUT /cart/clear-cart answered 200, then the two empty lines, no summary, no CLEAR CART, no badge, GET /cart/get-cart 200 with cartItems [] and totalPrice 0 (or 404), still empty after a reload; shots cart-clear-confirm and cart-cleared. Checkout (ECA-25): POST /orders/checkout answers 403 for the admin, 404 `No Items to Checkout.` for a cart with no lines and 404 `Cart not found.` for a shopper with no cart; GET /orders/my-orders is 404 (0 orders) for the fresh shopper; the summary has a primary CHECK OUT between TOTAL and CLEAR CART; with the cart emptied behind the page CHECK OUT shows the server message and no ORDER PLACED; with A x2 and B x1 and the POST held (CDP Fetch) CHECK OUT, steppers, REMOVE and CLEAR CART are disabled, a second click and Enter send nothing, and after release there is exactly one POST (201), one PUT /cart/clear-cart (200), then GET /cart/get-cart; GET /orders/my-orders goes 0 -> 1 with the cart as clicked, the cart is empty and the badge gone; the same /cart route shows ORDER PLACED, the thank-you line, the lines and TOTAL as clicked, KEEP SHOPPING to /, Sakura panel and Surface card tokens, badge beside the text at 1440 and above it at 390; back on /cart is the empty state; at 1440 light a shopper whose PUT clear-cart fails (CDP Fetch.failRequest) still sees ORDER PLACED, one POST, one PUT, a reload of the cart and no second POST after 3 s; shots cart-checkout, cart-order-placed and cart-order-placed-clear-failed. Supply (ECA-30): the server refuses add-to-cart for a missing or archived product (400 `Product is not available`), 6 of a product (400 `Limited supply: max 5`), update-cart-quantity 6 (400 same) and checkout with an archived item (400 `Remove unavailable items to check out.`, no order); a cart row of a product archived with out_of_stock, discontinued or no reason shows `Out of stock`, `Discontinued` or `Not for sale right now`, CHECK OUT is disabled with the line above it and REMOVE releases it; a row whose product request fails shows `Couldn't load this item` with the same hold; steppers stop at 5 (cart rows) and at 5 minus the cart quantity (product page) with `Limited supply: max 5`; an archived product's page shows its tag, no ADD TO CART (shopper and guest); with the server changed behind the open page, ADD TO CART and CHECK OUT show the server text and keep quantity and rows, one request each; every new string equals DESIGN.md Copy. Summary dash (ECA-30R2): while a cart row cannot load (its GET /products/:id failed in the browser) ORDER SUMMARY Items and TOTAL read a dash with no $ (the server's totalPrice stays real), the row is a name, an empty tile and REMOVE (no tin, stepper or subtotal), CHECK OUT is held with the line in the Text colour, and removing that row brings the real numbers back; tagged rows keep their quantity with a disabled stepper; the product page stepper reads 0 at 5 in the cart. Shots cart-summary-dash, cart-unavailable-tags, cart-load-failed, cart-cap, product-cap and product-unavailable.",
        async run(page, { width, state, shot }) {
            const checks = [];
            const screenshots = [];
            const base = apiBase();
            const net = await watchNetwork(state);
            const at = (path) => new URL(path, BASE).href;
            const q = (value) => JSON.stringify(value);
            const json = (res) => res.json();
            const mark = randomBytes(3).toString("hex");
            const PRICE = 19.99;
            const PRICE_B = 24.5;
            const PRICE_C = 1;
            // ECA-30: the row whose product request fails in the browser (the server now refuses unknown ids).
            const LOAD_FAILED = "Couldn't load this item";
            const cents = (n) => Math.round(n * 100) / 100;
            const near = (a, b) => Math.abs(a - b) < 0.005;
            const JSON_HEADERS = { "Content-Type": "application/json" };
            const loginToken = async (credentials) => {
                const res = await fetch(`${base}/users/login`, {
                    method: "POST",
                    headers: JSON_HEADERS,
                    body: JSON.stringify(credentials),
                });
                return { status: res.status, token: (await res.json()).access };
            };
            const as = (token) => ({ ...JSON_HEADERS, Authorization: `Bearer ${token}` });
            const text = (selector) =>
                page.run(`document.querySelector(${q(selector)})?.textContent.trim() ?? null`);
            const open = async (path, ready) => {
                await page.navigate(at(path));
                await page.waitFor(ready, 15000);
                await settle(page);
            };
            const fill = (id, value) =>
                page.run(`(() => {
                    const el = document.querySelector("#login-${id}");
                    el.value = ${q(value)};
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                })()`);
            const clickButton = (label) =>
                page.run(
                    `[...document.querySelectorAll("main button")].find((b) => b.textContent.trim().toLowerCase() === ${q(label)}).click()`,
                );
            const clickLabel = (label) =>
                page.run(
                    `document.querySelector(${q(`main button[aria-label=${q(label)}]`)}).click()`,
                );
            const badge = () => text(".cm-nav .cm-cart-count");
            const qty = () => text(".cm-qty-value");
            const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
            // ECA-30R2: while any row cannot load, ORDER SUMMARY Items and TOTAL read "—" (no amount);
            // otherwise the server's quantities and totalPrice. One line per check site.
            const DASH = "\u2014";
            const expectedSummary = (cart, failing) => [
                "Items",
                failing ? DASH : String(cart.cartItems.reduce((n, i) => n + i.quantity, 0)),
                "Total",
                failing ? DASH : usd.format(cart.totalPrice),
            ];
            // theme.css values the cart page must use (Primary, Surface, Border).
            const TOKENS = {
                light: {
                    primary: "#345c36",
                    surface: "#fbf9f4",
                    border: "#d9d3c4",
                    text: "#1e3522",
                    muted: "#56664f",
                    tertiary: "#7db53c",
                },
                dark: {
                    primary: "#8cc04a",
                    surface: "#326e43",
                    border: "#77a56a",
                    text: "#f3efe4",
                    muted: "#e0e8d8",
                    tertiary: "#8cc04a",
                },
            };
            const cartCalls = (from) =>
                net.requests.slice(from).filter((r) => r.url.startsWith(`${base}/cart/`));
            const posts = () =>
                net.requests.filter(
                    (r) => r.method === "POST" && r.url === `${base}/cart/add-to-cart`,
                );
            const rgb = (hex) =>
                `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

            const adminAuth = await loginToken(seedLogin("admin"));
            const adminCall = (method, path, body) =>
                fetch(`${base}${path}`, {
                    method,
                    headers: as(adminAuth.token),
                    body: body ? JSON.stringify(body) : undefined,
                });
            let product;
            let productB;
            let productC;
            let productD;
            let pauser = null;
            // Fails the browser's GET /products/<C> (CDP Fetch.failRequest) so C's cart row cannot load.
            let failC = null;

            try {
                const made = await adminCall("POST", "/products", {
                    name: `Verify Cart Tin ${mark}`,
                    description: `Verify cart description ${mark}`,
                    price: PRICE,
                });
                product = await made.json();
                checks.push({
                    check: "admin API: the test product is created (201) at 19.99",
                    ok: made.status === 201 && product.price === PRICE,
                    detail: `status ${made.status}`,
                });
                const path = `/products/${product._id}`;
                const madeB = await adminCall("POST", "/products", {
                    name: `Verify Cart Tin B ${mark}`,
                    description: `Verify cart B description ${mark}`,
                    price: PRICE_B,
                });
                productB = await madeB.json();
                checks.push({
                    check: "admin API: the second test product is created (201) at 24.5",
                    ok: madeB.status === 201 && productB.price === PRICE_B,
                    detail: `status ${madeB.status}`,
                });
                const madeC = await adminCall("POST", "/products", {
                    name: `Verify Cart Tin C ${mark}`,
                    description: `Verify cart C description ${mark}`,
                    price: PRICE_C,
                });
                productC = await madeC.json();
                checks.push({
                    check: "admin API: the third test product (its row fails to load in the browser) is created (201) at 1",
                    ok: madeC.status === 201 && productC.price === PRICE_C,
                    detail: `status ${madeC.status}`,
                });
                const madeD = await adminCall("POST", "/products", {
                    name: `Verify Cart Tin D ${mark}`,
                    description: `Verify cart D description ${mark}`,
                    price: 12.5,
                });
                productD = await madeD.json();
                checks.push({
                    check: "admin API: the fourth test product (made unavailable with a reason, ECA-30) is created (201) at 12.5",
                    ok: madeD.status === 201 && productD.price === 12.5,
                    detail: `status ${madeD.status}`,
                });

                for (const theme of ["light", "dark"]) {
                    const check = (name, ok, detail) =>
                        checks.push({ check: `${theme}: ${name}`, ok, detail });
                    const errorsBefore = page.consoleErrors.length;

                    // Guest: the Log in block stays, no stepper, no Cart link.
                    await page.navigate(BASE);
                    await page.run(
                        `localStorage.clear(); localStorage.setItem("theme", ${q(theme)})`,
                    );
                    await open(path, ".cm-product-title");
                    const guest = await page.run(`({
                        logIn: [...document.querySelectorAll("main a")].some((a) => a.textContent.trim() === "Log in" && a.getAttribute("href") === "/login"),
                        stepper: !!document.querySelector(".cm-qty, .cm-add-row"),
                        cartLink: !!document.querySelector('.cm-nav a[href="/cart"]'),
                    })`);
                    check(
                        "guest keeps the Log in block, no stepper, no Cart link",
                        guest.logIn && !guest.stepper && !guest.cartLink,
                        JSON.stringify(guest),
                    );

                    // AC4: the seed admin sees no Add to cart, no Cart link, and the server says 403.
                    await page.run(`localStorage.setItem("token", ${q(adminAuth.token)})`);
                    await open(path, ".cm-product-title");
                    const admin = await page.run(`({
                        stepper: !!document.querySelector(".cm-qty, .cm-add-row, .cm-add"),
                        qtyLabel: document.querySelector("main").textContent.toUpperCase().includes("QUANTITY"),
                        buttons: document.querySelectorAll("main button").length,
                        cartLink: !!document.querySelector('.cm-nav a[href="/cart"]'),
                        badge: !!document.querySelector(".cm-cart-count"),
                        logIn: !!document.querySelector(".cm-guest-block"),
                    })`);
                    check(
                        "admin sees no stepper, no ADD TO CART, no Cart link, no badge, no Log in block",
                        !admin.stepper &&
                            !admin.qtyLabel &&
                            admin.buttons === 0 &&
                            !admin.cartLink &&
                            !admin.badge &&
                            !admin.logIn,
                        JSON.stringify(admin),
                    );
                    const adminAdd = await fetch(`${base}/cart/add-to-cart`, {
                        method: "POST",
                        headers: as(adminAuth.token),
                        body: JSON.stringify({
                            productId: product._id,
                            quantity: 1,
                            subtotal: PRICE,
                        }),
                    });
                    check(
                        "API: POST /cart/add-to-cart as the seed admin is 403",
                        adminAdd.status === 403,
                        `status ${adminAdd.status}`,
                    );
                    screenshots.push(
                        await shot(`cart-product-admin-${theme}-${width}`, { full: true }),
                    );

                    // AC3/AC6: the seed admin types /cart and lands on /dashboard, with no /cart/* request.
                    const adminCartGet = await fetch(`${base}/cart/get-cart`, {
                        headers: as(adminAuth.token),
                    });
                    check(
                        "API: GET /cart/get-cart as the seed admin is 403",
                        adminCartGet.status === 403,
                        `status ${adminCartGet.status}`,
                    );
                    const adminMark = net.requests.length;
                    await page.navigate(at("/cart"));
                    await page.until(
                        `location.pathname === "/dashboard"`,
                        "admin to leave /cart",
                        10000,
                    );
                    await settle(page);
                    check(
                        "admin typing /cart lands on /dashboard and the browser sent no /cart/* request",
                        cartCalls(adminMark).length === 0,
                        `${await page.run("location.pathname")}; cart requests ${cartCalls(adminMark).length}`,
                    );

                    // Guest: /cart goes to /login.
                    await page.run(`localStorage.removeItem("token")`);
                    await page.navigate(at("/cart"));
                    await page.until(
                        `location.pathname === "/login"`,
                        "guest to reach /login",
                        10000,
                    );
                    check(
                        "guest typing /cart lands on /login",
                        (await page.run("location.pathname")) === "/login",
                        await page.run("location.pathname"),
                    );

                    // A fresh shopper per theme, so the cart starts empty.
                    const email = `verify-cart-${mark}-${theme}@example.com`;
                    const password = randomBytes(9).toString("hex");
                    const reg = await fetch(`${base}/users/register`, {
                        method: "POST",
                        headers: JSON_HEADERS,
                        body: JSON.stringify({
                            firstName: "Verify",
                            lastName: "Cart",
                            email,
                            mobileNo: `09${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`,
                            password,
                        }),
                    });
                    check(
                        "API: a fresh shopper registers (201)",
                        reg.status === 201,
                        `status ${reg.status}`,
                    );
                    const shopperAuth = await loginToken({ email, password });
                    const firstCart = await fetch(`${base}/cart/get-cart`, {
                        headers: as(shopperAuth.token),
                    });
                    check(
                        "API: GET /cart/get-cart is 404 for the new shopper before the first add",
                        firstCart.status === 404,
                        `status ${firstCart.status}`,
                    );

                    // Log in through the form.
                    await page.run(`localStorage.removeItem("token")`);
                    await open("/login", "main form");
                    await fill("email", email);
                    await fill("password", password);
                    await page.run(
                        `document.querySelector("main form button[type=submit]").click()`,
                    );
                    await page.until(`location.pathname !== "/login"`, "login to finish", 10000);
                    await settle(page);
                    await open(path, ".cm-add");
                    check(
                        "shopper has no badge on an empty cart (404)",
                        (await badge()) === null,
                        String(await badge()),
                    );

                    // AC2/AC7: no cart (404) = the empty state, not an error. Opened by typing the URL.
                    const emptyMark = net.responses.length;
                    await open("/cart", ".cm-cart-empty");
                    const seen404 = net.responses
                        .slice(emptyMark)
                        .find((r) => r.url === `${base}/cart/get-cart` && r.type !== "Preflight");
                    const empty = await page.run(`(() => {
                        const card = document.querySelector(".cm-cart-empty");
                        const r = (el) => el.getBoundingClientRect();
                        const link = card.querySelector("a");
                        return {
                            lines: [...card.querySelectorAll("h2, p")].map((el) => el.textContent.trim()),
                            link: link.textContent.trim().toLowerCase(),
                            href: link.getAttribute("href"),
                            linkH: Math.round(r(link).height),
                            h1: document.querySelector("main h1").textContent.trim().toLowerCase(),
                            summary: !!document.querySelector(".cm-cart-summary"),
                            alert: !!document.querySelector('main [role="alert"]'),
                            rows: document.querySelectorAll(".cm-cart-row").length,
                            bowl: !!card.querySelector("img") && card.querySelector("img").naturalWidth > 0,
                            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                            surface: getComputedStyle(card).backgroundColor,
                            border: getComputedStyle(card).borderTopColor,
                            title: getComputedStyle(card.querySelector("h2")).color,
                        };
                    })()`);
                    check(
                        "browser GET /cart/get-cart is 404 for the new shopper",
                        seen404?.status === 404,
                        `status ${seen404?.status ?? "no call seen"}`,
                    );
                    check(
                        "empty cart shows exactly `Nothing in the bowl yet`, `Your cart is empty.` and KEEP SHOPPING (/), under YOUR CART",
                        JSON.stringify(empty.lines) ===
                            JSON.stringify(["Nothing in the bowl yet", "Your cart is empty."]) &&
                            empty.link === "keep shopping" &&
                            empty.href === "/" &&
                            empty.h1 === "your cart" &&
                            empty.bowl,
                        JSON.stringify(empty),
                    );
                    check(
                        "empty cart has no summary, no rows and no error alert",
                        !empty.summary && !empty.alert && empty.rows === 0,
                        JSON.stringify({
                            summary: empty.summary,
                            alert: empty.alert,
                            rows: empty.rows,
                        }),
                    );
                    check(
                        "empty card: KEEP SHOPPING is 44px+ high, no sideways scroll, colours are the theme tokens",
                        empty.linkH >= 44 &&
                            empty.overflow <= 0 &&
                            empty.surface === rgb(TOKENS[theme].surface) &&
                            empty.border === rgb(TOKENS[theme].border) &&
                            empty.title === rgb(TOKENS[theme].primary),
                        JSON.stringify({ h: empty.linkH, overflow: empty.overflow }),
                    );
                    screenshots.push(await shot(`cart-empty-${theme}-${width}`, { full: true }));
                    await open(path, ".cm-add");
                    const before = await page.run(`({
                        label: document.querySelector(".cm-qty-field .label")?.textContent.trim(),
                        minusDisabled: document.querySelector('button[aria-label="Decrease quantity"]').disabled,
                        add: [...document.querySelectorAll("main .btn-primary")].map((b) => b.textContent.trim()),
                        view: [...document.querySelectorAll("main a")].some((a) => a.textContent.trim().toLowerCase() === "view cart"),
                        banner: !!document.querySelector(".cm-added"),
                        btn: [...document.querySelectorAll(".cm-qty-btn")].map((b) => [Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]),
                        cartHref: document.querySelector('.cm-nav a[href="/cart"]')?.getAttribute("href"),
                        logIn: !!document.querySelector(".cm-guest-block"),
                    })`);
                    check(
                        "shopper sees QUANTITY, stepper at 1 with − disabled, one ADD TO CART, no banner or VIEW CART yet, no Log in block",
                        before.label === "Quantity" &&
                            (await qty()) === "1" &&
                            before.minusDisabled &&
                            before.add.length === 1 &&
                            before.add[0].toLowerCase() === "add to cart" &&
                            !before.view &&
                            !before.banner &&
                            !before.logIn,
                        JSON.stringify(before),
                    );
                    check(
                        "stepper buttons are 44x44 and the Cart link goes to /cart",
                        before.btn.length === 2 &&
                            before.btn.every(([w, h]) => w >= 44 && h >= 44) &&
                            before.cartHref === "/cart",
                        JSON.stringify(before.btn),
                    );
                    await clickLabel("Decrease quantity");
                    check("clicking − at 1 stays at 1", (await qty()) === "1", String(await qty()));
                    screenshots.push(await shot(`cart-product-${theme}-${width}`, { full: true }));

                    // AC1/AC2/AC6: add 2.
                    await clickLabel("Increase quantity");
                    check("+ raises the stepper to 2", (await qty()) === "2", String(await qty()));
                    const postsBefore = posts().length;
                    await clickButton("add to cart");
                    await page.waitFor(".cm-added", 10000);
                    await page.until(
                        `document.querySelector(".cm-cart-count")?.textContent.trim() === "2"`,
                        "badge to show 2",
                        8000,
                    );
                    const sent = posts().slice(postsBefore);
                    const body = JSON.parse(sent[0]?.postData ?? "{}");
                    check(
                        "one POST /cart/add-to-cart; productId, whole-number quantity 2, numeric subtotal = quantity x price",
                        sent.length === 1 &&
                            Object.keys(body).sort().join() === "productId,quantity,subtotal" &&
                            body.productId === product._id &&
                            Number.isInteger(body.quantity) &&
                            body.quantity === 2 &&
                            typeof body.subtotal === "number" &&
                            near(body.subtotal, cents(2 * PRICE)),
                        JSON.stringify(body),
                    );
                    const bannerText = await text(".cm-added");
                    check(
                        "banner reads `Added 2 × <name> to your cart.`",
                        bannerText === `Added 2 × ${product.name} to your cart.`,
                        String(bannerText),
                    );
                    let serverCart = (
                        await json(
                            await fetch(`${base}/cart/get-cart`, {
                                headers: as(shopperAuth.token),
                            }),
                        )
                    ).cart;
                    let line = serverCart.cartItems.find((i) => i.productId === product._id);
                    check(
                        "GET /cart/get-cart has the line: quantity 2, subtotal 39.98 (= the POST subtotal)",
                        line?.quantity === 2 &&
                            near(line.subtotal, 39.98) &&
                            near(line.subtotal, body.subtotal),
                        JSON.stringify(line),
                    );
                    check("nav badge shows 2", (await badge()) === "2", String(await badge()));
                    const layout = await page.run(`(() => {
                        const r = (el) => el && el.getBoundingClientRect();
                        const price = r(document.querySelector(".cm-product-price"));
                        const banner = r(document.querySelector(".cm-added"));
                        const label = r(document.querySelector(".cm-qty-field .label"));
                        const stepper = r(document.querySelector(".cm-qty"));
                        const row = r(document.querySelector(".cm-add-row"));
                        const add = r(document.querySelector(".cm-add-row .btn-primary"));
                        const view = document.querySelector(".cm-add-row a.btn");
                        const viewBox = r(view);
                        const bg = getComputedStyle(document.querySelector(".cm-cart-count")).backgroundColor;
                        return {
                            order: price.bottom <= banner.top && banner.bottom <= label.top && label.bottom <= stepper.top && stepper.bottom <= add.top,
                            row: row.width,
                            add: add.width,
                            view: viewBox.width,
                            addH: add.height,
                            viewH: viewBox.height,
                            viewBelow: viewBox.top >= add.bottom - 1,
                            viewSameRow: Math.abs(viewBox.top - add.top) < 1,
                            href: view.getAttribute("href"),
                            viewBorder: getComputedStyle(view).borderTopWidth,
                            badgeBg: bg,
                            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                        };
                    })()`);
                    check(
                        "banner sits between the price and QUANTITY; VIEW CART href is /cart",
                        layout.order && layout.href === "/cart",
                        JSON.stringify(layout),
                    );
                    if (width >= 992) {
                        check(
                            "1440: ADD TO CART : VIEW CART is 8:4 in one row (2:1 within 2%), both 44px+ high",
                            layout.viewSameRow &&
                                Math.abs(layout.add / layout.view - 2) <= 0.04 &&
                                layout.addH >= 44 &&
                                layout.viewH >= 44,
                            `add ${layout.add}, view ${layout.view}`,
                        );
                    } else {
                        check(
                            "390: VIEW CART is below ADD TO CART, both the full container width",
                            layout.viewBelow &&
                                Math.abs(layout.add - layout.row) <= 1 &&
                                Math.abs(layout.view - layout.row) <= 1,
                            `row ${layout.row}, add ${layout.add}, view ${layout.view}`,
                        );
                    }
                    check(
                        "nav badge uses the Sakura token",
                        layout.badgeBg === rgb("#e289b3"),
                        layout.badgeBg,
                    );
                    check("no horizontal scroll", layout.overflow <= 0, `${layout.overflow}px`);
                    screenshots.push(
                        await shot(`cart-product-added-${theme}-${width}`, { full: true }),
                    );

                    // AC8: 2 then 1 more of the same product = 3.
                    await clickLabel("Decrease quantity");
                    check(
                        "− brings the stepper back to 1",
                        (await qty()) === "1",
                        String(await qty()),
                    );
                    await clickButton("add to cart");
                    await page.until(
                        `document.querySelector(".cm-cart-count")?.textContent.trim() === "3"`,
                        "badge to show 3",
                        8000,
                    );
                    const second = JSON.parse(posts().at(-1)?.postData ?? "{}");
                    serverCart = (
                        await json(
                            await fetch(`${base}/cart/get-cart`, {
                                headers: as(shopperAuth.token),
                            }),
                        )
                    ).cart;
                    line = serverCart.cartItems.find((i) => i.productId === product._id);
                    check(
                        "second POST is quantity 1, subtotal 19.99; server line accumulates to quantity 3, subtotal 59.97",
                        second.quantity === 1 &&
                            near(second.subtotal, PRICE) &&
                            serverCart.cartItems.length === 1 &&
                            line?.quantity === 3 &&
                            near(line.subtotal, 59.97),
                        JSON.stringify({ second, line }),
                    );
                    check(
                        "banner now reads `Added 1 × <name> to your cart.` and the badge shows 3",
                        (await text(".cm-added")) === `Added 1 × ${product.name} to your cart.` &&
                            (await badge()) === "3",
                        `${await text(".cm-added")} / ${await badge()}`,
                    );

                    // Reload: the badge is restored from GET /cart/get-cart.
                    await open(path, ".cm-add");
                    await page.until(
                        `document.querySelector(".cm-cart-count")?.textContent.trim() === "3"`,
                        "badge to show 3 after reload",
                        8000,
                    );
                    check(
                        "after a reload the badge is still 3",
                        (await badge()) === "3",
                        String(await badge()),
                    );

                    // AC1/AC5/AC6: A x3 (above), B x1, and a line whose product does not exist.
                    const addLine = (body) =>
                        fetch(`${base}/cart/add-to-cart`, {
                            method: "POST",
                            headers: as(shopperAuth.token),
                            body: JSON.stringify(body),
                        });
                    const addB = await addLine({
                        productId: productB._id,
                        quantity: 1,
                        subtotal: PRICE_B,
                    });
                    const addC = await addLine({
                        productId: productC._id,
                        quantity: 4,
                        subtotal: 4 * PRICE_C,
                    });
                    check(
                        "API: adding B x1 and C x4 (a real product whose page request will fail) answer 201",
                        addB.status === 201 && addC.status === 201,
                        `B ${addB.status}, C ${addC.status}`,
                    );
                    const filledCart = (
                        await json(
                            await fetch(`${base}/cart/get-cart`, {
                                headers: as(shopperAuth.token),
                            }),
                        )
                    ).cart;
                    const wanted = [];
                    for (const line of filledCart.cartItems) {
                        const res = await fetch(`${base}/products/${line.productId}`);
                        const body = res.status === 200 ? await res.json() : null;
                        // C answers 200 here, but the browser's request for it is failed on purpose.
                        const failing = line.productId === productC._id;
                        wanted.push({
                            status: failing ? "browser request fails" : res.status,
                            name: failing ? LOAD_FAILED : body.name,
                            each: body && !failing ? `${usd.format(body.price)} each` : null,
                            quantity: String(line.quantity),
                            subtotal: usd.format(line.subtotal),
                            price: body && !failing ? body.price : null,
                            rawQuantity: line.quantity,
                            rawSubtotal: line.subtotal,
                        });
                    }
                    const totalQty = filledCart.cartItems.reduce((n, i) => n + i.quantity, 0);
                    check(
                        "API: GET /cart/get-cart has 3 lines (A x3, B x1, C x4); the first two products answer 200 and C's request is the one failed in the browser",
                        filledCart.cartItems.length === 3 &&
                            wanted.map((w) => w.status).join() ===
                                "200,200,browser request fails" &&
                            totalQty === 8,
                        JSON.stringify(wanted.map((w) => w.status)),
                    );

                    // AC2 (ECA-30): C's GET /products/:id is failed at the network level from here until its row is removed.
                    failC = await pausePatches(state, `${base}/products/${productC._id}`, "GET");
                    failC.fail();
                    const cartMark = net.requests.length;
                    await open("/cart", ".cm-cart-row");
                    await page.until(
                        `[...document.querySelectorAll(".cm-cart-name")].every((el) => el.textContent.trim())`,
                        "product names to load",
                        10000,
                    );
                    const filled = await page.run(`(() => {
                        const r = (el) => el.getBoundingClientRect();
                        const rows = [...document.querySelectorAll(".cm-cart-row")].map((row) => {
                            const tin = [...row.querySelectorAll(".cm-tin img")].find((i) => i.offsetWidth > 0);
                            return {
                                name: row.querySelector(".cm-cart-name").textContent.trim(),
                                each: row.querySelector(".cm-cart-each")?.textContent.trim() ?? null,
                                quantity: row.querySelector(".cm-qty-value")?.textContent.trim() ?? null,
                                subtotal: row.querySelector(".cm-cart-subtotal")?.textContent.trim() ?? null,
                                tinLoaded: !!tin && tin.naturalWidth > 0,
                                qtyH: row.querySelector(".cm-qty") ? Math.round(r(row.querySelector(".cm-qty")).height) : null,
                                // ECA-30R2: a row that cannot load is an empty tile, a name and REMOVE.
                                placeholder: !row.querySelector(".cm-tin, .cm-qty, .cm-cart-subtotal") && !!row.querySelector(".cm-cart-remove"),
                                // ECA-21 geometry: where the subtotal sits in its row.
                                geo: !row.querySelector(".cm-cart-subtotal") ? null : (() => {
                                    const sub = r(row.querySelector(".cm-cart-subtotal"));
                                    const qty = r(row.querySelector(".cm-qty"));
                                    const box = r(row);
                                    const each = row.querySelector(".cm-cart-each");
                                    return {
                                        rowRight: Math.round(box.right),
                                        subRight: Math.round(sub.right),
                                        subLeft: Math.round(sub.left),
                                        subH: Math.round(sub.height),
                                        qtyRight: Math.round(qty.right),
                                        sameLine: Math.abs((sub.top + sub.bottom) / 2 - (qty.top + qty.bottom) / 2) <= 2,
                                        eachRight: each ? Math.round(r(each).right) : null,
                                        fontSize: getComputedStyle(row.querySelector(".cm-cart-subtotal")).fontSize,
                                        align: getComputedStyle(row.querySelector(".cm-cart-subtotal")).textAlign,
                                        color: getComputedStyle(row.querySelector(".cm-cart-subtotal")).color,
                                        font: getComputedStyle(row.querySelector(".cm-cart-subtotal")).fontVariantNumeric,
                                        rowOverflow: row.scrollWidth - row.clientWidth,
                                    };
                                })(),
                            };
                        });
                        const list = r(document.querySelector(".cm-cart-list"));
                        const sum = document.querySelector(".cm-cart-summary");
                        const sumBox = r(sum);
                        const keep = [...document.querySelectorAll("main a")].find((a) => a.textContent.trim().toLowerCase().includes("keep shopping"));
                        const h1 = document.querySelector("main h1");
                        return {
                            rows,
                            h1: h1.textContent.trim().toLowerCase(),
                            h1Color: getComputedStyle(h1).color,
                            keepHref: keep?.getAttribute("href"),
                            keepH: keep ? Math.round(r(keep).height) : 0,
                            summaryTitle: sum.querySelector(".cm-cart-summary-title").textContent.trim().toLowerCase(),
                            summaryLine: [...sum.querySelectorAll(".cm-cart-summary-line span")].map((el) => el.textContent.trim()),
                            rightOf: sumBox.left >= list.right - 1 && sumBox.top < list.bottom,
                            below: sumBox.top >= list.bottom - 1,
                            listW: Math.round(list.width),
                            summaryW: Math.round(sumBox.width),
                            alert: !!document.querySelector('main [role="alert"]'),
                            empty: !!document.querySelector(".cm-cart-empty"),
                            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                            surface: getComputedStyle(sum).backgroundColor,
                            border: getComputedStyle(sum).borderTopColor,
                            subtotalFont: getComputedStyle(document.querySelector(".cm-cart-subtotal")).fontVariantNumeric,
                        };
                    })()`);
                    check(
                        "every row equals GET /cart/get-cart + GET /products/:id: name, `$x.xx each`, quantity, subtotal; the row whose product request fails is `Couldn't load this item`: placeholder only, no price line, no stepper, no subtotal (ECA-30R2)",
                        filled.rows.length === wanted.length &&
                            filled.rows.every((row, i) =>
                                wanted[i].price === null
                                    ? row.name === wanted[i].name &&
                                      row.each === null &&
                                      row.quantity === null &&
                                      row.subtotal === null &&
                                      row.placeholder
                                    : row.name === wanted[i].name &&
                                      row.each === wanted[i].each &&
                                      row.quantity === wanted[i].quantity &&
                                      row.subtotal === wanted[i].subtotal,
                            ),
                        JSON.stringify(filled.rows),
                    );
                    check(
                        "every loadable row's TinImage loaded (naturalWidth > 0) and the quantity pill is 44px+ high",
                        filled.rows.every(
                            (row) => row.placeholder || (row.tinLoaded && row.qtyH >= 44),
                        ),
                        JSON.stringify(filled.rows.map((row) => [row.tinLoaded, row.qtyH])),
                    );
                    const productCalls = net.requests
                        .slice(cartMark)
                        .filter((r) => r.method === "GET" && r.url.startsWith(`${base}/products/`))
                        .map((r) => r.url.slice(`${base}/products/`.length))
                        .sort();
                    check(
                        "browser: exactly one GET /products/:id per product in the cart",
                        JSON.stringify(productCalls) ===
                            JSON.stringify([product._id, productB._id, productC._id].sort()),
                        JSON.stringify(productCalls),
                    );
                    check(
                        "heading YOUR CART, KEEP SHOPPING links to /, ORDER SUMMARY shows Items as a dash while C cannot load (ECA-30R2; the cart holds 8 tins)",
                        filled.h1 === "your cart" &&
                            filled.keepHref === "/" &&
                            filled.keepH >= 44 &&
                            filled.summaryTitle === "order summary" &&
                            JSON.stringify(filled.summaryLine.slice(0, 2)) ===
                                JSON.stringify(["Items", DASH]),
                        JSON.stringify({
                            h1: filled.h1,
                            keep: filled.keepHref,
                            summary: filled.summaryLine,
                        }),
                    );
                    check(
                        "no error alert, no empty state, no sideways scroll",
                        !filled.alert && !filled.empty && filled.overflow <= 0,
                        JSON.stringify({
                            alert: filled.alert,
                            empty: filled.empty,
                            overflow: filled.overflow,
                        }),
                    );
                    if (width >= 1024) {
                        check(
                            "summary sits right of the items (380px wide) at this width",
                            filled.rightOf && Math.abs(filled.summaryW - 380) <= 1,
                            JSON.stringify({ list: filled.listW, summary: filled.summaryW }),
                        );
                    } else {
                        check(
                            "summary sits under the items below 1024px",
                            filled.below && !filled.rightOf,
                            JSON.stringify({ list: filled.listW, summary: filled.summaryW }),
                        );
                    }
                    check(
                        "colours are the theme tokens (title Primary, summary Surface and Border); prices use tabular numbers",
                        filled.h1Color === rgb(TOKENS[theme].primary) &&
                            filled.surface === rgb(TOKENS[theme].surface) &&
                            filled.border === rgb(TOKENS[theme].border) &&
                            filled.subtotalFont.includes("tabular-nums"),
                        JSON.stringify({
                            h1: filled.h1Color,
                            surface: filled.surface,
                            font: filled.subtotalFont,
                        }),
                    );
                    screenshots.push(await shot(`cart-filled-${theme}-${width}`, { full: true }));

                    // ---- ECA-21: every row's subtotal = quantity x price ----
                    // Rows whose product answers 200 can be priced; the unknown line only shows the server value.
                    const priced = filled.rows
                        .map((row, i) => ({ row, want: wanted[i] }))
                        .filter(({ want }) => want.price !== null);
                    check(
                        "ECA-21: every priced row shows usd(quantity x GET /products/:id price) == usd(GET /cart/get-cart subtotal), and the raw server subtotal is that product within a cent",
                        priced.length === 2 &&
                            priced.every(
                                ({ row, want }) =>
                                    row.subtotal === usd.format(want.rawQuantity * want.price) &&
                                    row.subtotal === usd.format(want.rawSubtotal) &&
                                    near(want.rawSubtotal, want.rawQuantity * want.price),
                            ),
                        JSON.stringify(
                            priced.map(({ row, want }) => [
                                row.subtotal,
                                want.rawQuantity,
                                want.price,
                                want.rawSubtotal,
                            ]),
                        ),
                    );
                    check(
                        "ECA-21: every shown subtotal is $, thousands separators and exactly 2 decimals, computed font-variant-numeric has tabular-nums (the unknown line shows none)",
                        filled.rows.every(
                            (row) =>
                                row.placeholder ||
                                (/^\$\d{1,3}(,\d{3})*\.\d{2}$/.test(row.subtotal) &&
                                    row.geo.font.includes("tabular-nums")),
                        ),
                        JSON.stringify(filled.rows.map((row) => [row.subtotal, row.geo?.font])),
                    );
                    check(
                        "ECA-21: the subtotal is one right-aligned line inside its row (right edge in the row, at the row end below 768px and before REMOVE from 768px, no wrap, no overflow) in the Text colour",
                        filled.rows.every(
                            (row) =>
                                row.placeholder ||
                                (row.geo.align === "right" &&
                                    row.geo.subRight <= row.geo.rowRight &&
                                    // ECA-23: from 768px REMOVE takes the last column, so the subtotal ends before it.
                                    (width >= 768 || row.geo.subRight >= row.geo.rowRight - 1) &&
                                    row.geo.subH <= 46 &&
                                    row.geo.rowOverflow <= 0 &&
                                    row.geo.color === rgb(TOKENS[theme].text)),
                        ),
                        JSON.stringify(filled.rows.map((row) => row.geo)),
                    );
                    check(
                        "ECA-21: the subtotal sits on the stepper's line, to its right (390: price each is on the line above; 1440: right of the price each too)",
                        filled.rows.every(
                            (row) =>
                                row.placeholder ||
                                (row.geo.sameLine &&
                                    row.geo.subLeft >= row.geo.qtyRight &&
                                    (width < 768 ||
                                        row.geo.eachRight === null ||
                                        row.geo.subLeft >= row.geo.eachRight)),
                        ),
                        JSON.stringify(
                            filled.rows.map((row) => [
                                row.geo?.sameLine,
                                row.geo?.subLeft,
                                row.geo?.qtyRight,
                            ]),
                        ),
                    );
                    screenshots.push(await shot(`cart-subtotal-${theme}-${width}`, { full: true }));

                    // ---- ECA-22: TOTAL = the server's totalPrice = the sum of the row subtotals ----
                    // The sum covers every line, the unknown one included: the server adds all subtotals.
                    const toCents = (n) => Math.round(n * 100);
                    const dollars = (s) => Number(s.replace(/[$,]/g, ""));
                    const totalMoney = /^\$\d{1,3}(,\d{3})*\.\d{2}$/;
                    const totalGeo = () =>
                        page.run(`(() => {
                            const r = (el) => el.getBoundingClientRect();
                            const sum = document.querySelector(".cm-cart-summary");
                            const line = sum.querySelector(".cm-cart-summary-total");
                            const label = line.querySelector(".cm-cart-summary-total-label");
                            const value = line.querySelector(".cm-cart-summary-total-value");
                            const list = r(document.querySelector(".cm-cart-list"));
                            const box = r(sum);
                            const lineBox = r(line);
                            const items = sum.querySelectorAll(".cm-cart-summary-line")[0];
                            return {
                                total: value.textContent.trim(),
                                summaryText: sum.textContent,
                                rowSums: [...document.querySelectorAll(".cm-cart-subtotal")].map((el) => el.textContent.trim()),
                                font: getComputedStyle(value).fontVariantNumeric,
                                color: getComputedStyle(value).color,
                                labelColor: getComputedStyle(label).color,
                                ruleColor: getComputedStyle(line).borderTopColor,
                                ruleWidth: getComputedStyle(line).borderTopWidth,
                                labelLeft: Math.round(r(label).left),
                                valueRight: Math.round(r(value).right),
                                lineLeft: Math.round(lineBox.left),
                                lineRight: Math.round(lineBox.right),
                                labelMid: Math.round((r(label).top + r(label).bottom) / 2),
                                valueMid: Math.round((r(value).top + r(value).bottom) / 2),
                                itemsBottom: Math.round(r(items).bottom),
                                ruleTop: Math.round(lineBox.top),
                                rightOf: box.left >= list.right - 1 && box.top < list.bottom,
                                below: box.top >= list.bottom - 1,
                                summaryW: Math.round(box.width),
                                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                            };
                        })()`);
                    const geo0 = await totalGeo();
                    const cart0 = (
                        await json(
                            await fetch(`${base}/cart/get-cart`, {
                                headers: as(shopperAuth.token),
                            }),
                        )
                    ).cart;
                    check(
                        "ECA-22 API: GET /cart/get-cart (200) totalPrice == the sum of cartItems[].subtotal to the cent (all 3 lines)",
                        cart0.cartItems.length === 3 &&
                            toCents(cart0.totalPrice) ===
                                cart0.cartItems.reduce((n, i) => n + toCents(i.subtotal), 0),
                        JSON.stringify({
                            total: cart0.totalPrice,
                            subtotals: cart0.cartItems.map((i) => i.subtotal),
                        }),
                    );
                    check(
                        "ECA-22 + ECA-30R2: while C cannot load, Items and TOTAL on the page are a dash with no $; the server's totalPrice is still the sum of all 3 lines (the 2 shown row subtotals + C's server subtotal), so the dash is the client's choice",
                        geo0.total === DASH &&
                            !geo0.summaryText.includes("$") &&
                            geo0.rowSums.length === 2 &&
                            toCents(cart0.totalPrice) ===
                                geo0.rowSums.reduce((n, s) => n + toCents(dollars(s)), 0) +
                                    toCents(
                                        cart0.cartItems.find((i) => i.productId === productC._id)
                                            .subtotal,
                                    ) &&
                            JSON.stringify(filled.summaryLine) ===
                                JSON.stringify(expectedSummary(cart0, true)),
                        JSON.stringify({
                            total: geo0.total,
                            rows: geo0.rowSums,
                            summary: filled.summaryLine,
                        }),
                    );
                    check(
                        "ECA-22: TOTAL (a dash while C cannot load) has computed tabular-nums and the Text colour; label in the Text colour",
                        geo0.font.includes("tabular-nums") &&
                            geo0.color === rgb(TOKENS[theme].text) &&
                            geo0.labelColor === rgb(TOKENS[theme].text),
                        JSON.stringify({
                            font: geo0.font,
                            color: geo0.color,
                            label: geo0.labelColor,
                        }),
                    );
                    check(
                        "ECA-22: a 1px Border-token rule sits above the TOTAL row, under Items; label left and amount right on one row inside the card",
                        geo0.ruleColor === rgb(TOKENS[theme].border) &&
                            geo0.ruleWidth === "1px" &&
                            geo0.ruleTop >= geo0.itemsBottom &&
                            Math.abs(geo0.labelMid - geo0.valueMid) <= 8 &&
                            geo0.labelLeft - geo0.lineLeft <= 1 &&
                            geo0.lineRight - geo0.valueRight <= 1,
                        JSON.stringify(geo0),
                    );
                    check(
                        width >= 1024
                            ? "ECA-22: at this width the summary is right of the items (380px) and nothing scrolls sideways"
                            : "ECA-22: at this width the summary is under the items and nothing scrolls sideways",
                        geo0.overflow <= 0 &&
                            (width >= 1024
                                ? geo0.rightOf && Math.abs(geo0.summaryW - 380) <= 1
                                : geo0.below && !geo0.rightOf),
                        JSON.stringify({
                            rightOf: geo0.rightOf,
                            below: geo0.below,
                            w: geo0.summaryW,
                            overflow: geo0.overflow,
                        }),
                    );
                    screenshots.push(await shot(`cart-total-${theme}-${width}`, { full: true }));

                    // ---- ECA-20: change the quantity of a line ----
                    // The cart is A x3, B x1, C x4. B is the line we change; A and C
                    // line must stay exactly as the server has them.
                    const patchUrl = `${base}/cart/update-cart-quantity`;
                    const patchLine = (body, token = shopperAuth.token) =>
                        fetch(patchUrl, {
                            method: "PATCH",
                            headers: as(token),
                            body: JSON.stringify(body),
                        });
                    const said = async (res) => {
                        const body = await res.json();
                        return { status: res.status, text: body.error ?? body.message ?? null };
                    };
                    const currentCart = async () =>
                        (
                            await json(
                                await fetch(`${base}/cart/get-cart`, {
                                    headers: as(shopperAuth.token),
                                }),
                            )
                        ).cart;
                    const lineB = (cart) =>
                        cart.cartItems.find((i) => i.productId === productB._id);
                    const rejected = [
                        [
                            "newQuantity 0",
                            { productId: productB._id, newQuantity: 0 },
                            400,
                            "Quantity must be a positive integer",
                        ],
                        [
                            "newQuantity 1.5",
                            { productId: productB._id, newQuantity: 1.5 },
                            400,
                            "Quantity must be a positive integer",
                        ],
                        [
                            "newQuantity -1",
                            { productId: productB._id, newQuantity: -1 },
                            400,
                            "Quantity must be a positive integer",
                        ],
                        [
                            "productId not an id",
                            { productId: "nope", newQuantity: 2 },
                            400,
                            "Invalid product ID",
                        ],
                        [
                            "product not in the cart",
                            { productId: "6650a1b2c3d4e5f6071829fe", newQuantity: 2 },
                            404,
                            "Item not found in cart",
                        ],
                    ];
                    const rejectedAnswers = [];
                    for (const [label, body] of rejected) {
                        rejectedAnswers.push([label, await said(await patchLine(body))]);
                    }
                    check(
                        "API: update-cart-quantity answers 400 for 0, 1.5, -1 and a bad id, 404 `Item not found in cart` for a product not in the cart (server text)",
                        rejected.every(
                            ([label, , status, message], i) =>
                                rejectedAnswers[i][0] === label &&
                                rejectedAnswers[i][1].status === status &&
                                rejectedAnswers[i][1].text === message,
                        ),
                        JSON.stringify(rejectedAnswers),
                    );
                    const adminPatch = await said(
                        await patchLine(
                            { productId: productB._id, newQuantity: 2 },
                            adminAuth.token,
                        ),
                    );
                    check(
                        "API: update-cart-quantity as the seed admin is 403",
                        adminPatch.status === 403,
                        JSON.stringify(adminPatch),
                    );
                    const untouched = await currentCart();
                    check(
                        "API: those refused calls changed nothing (B is still x1)",
                        lineB(untouched).quantity === 1 && untouched.cartItems.length === 3,
                        JSON.stringify(untouched.cartItems.map((i) => i.quantity)),
                    );

                    const view = () =>
                        page.run(`(() => {
                            const r = (el) => el.getBoundingClientRect();
                            const rows = [...document.querySelectorAll(".cm-cart-row")].map((row) => {
                                const [minus, plus] = row.querySelectorAll(".cm-qty-btn");
                                return {
                                    name: row.querySelector(".cm-cart-name").textContent.trim(),
                                    quantity: row.querySelector(".cm-qty-value")?.textContent.trim() ?? null,
                                    subtotal: row.querySelector(".cm-cart-subtotal")?.textContent.trim() ?? null,
                                    minusOff: minus?.disabled ?? null,
                                    plusOff: plus?.disabled ?? null,
                                    labels: [minus?.getAttribute("aria-label"), plus?.getAttribute("aria-label")],
                                    error: row.querySelector('[role="alert"]')?.textContent.trim() ?? null,
                                };
                            });
                            const sum = document.querySelector(".cm-cart-summary");
                            const buttons = [...document.querySelectorAll(".cm-cart-row .cm-qty-btn")];
                            const totalLine = sum.querySelector(".cm-cart-summary-total");
                            return {
                                rows,
                                summary: [...sum.querySelectorAll(".cm-cart-summary-line span")].map((el) => el.textContent.trim()),
                                badge: document.querySelector(".cm-nav .cm-cart-count")?.textContent.trim() ?? null,
                                allOff: buttons.every((b) => b.disabled),
                                allOn: buttons.every((b) => !b.disabled),
                                smallest: Math.round(Math.min(...buttons.map((b) => Math.min(r(b).width, r(b).height)))),
                                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                                active: document.activeElement?.getAttribute("aria-label") ?? null,
                                labelVisible: !!document.querySelector(".cm-cart-row .cm-qty-field .label:not(.visually-hidden)"),
                                totalBorder: getComputedStyle(totalLine).borderTopColor,
                                totalFont: getComputedStyle(totalLine.lastElementChild).fontVariantNumeric,
                            };
                        })()`);
                    const stepB = (which) =>
                        page.run(`(() => {
                            const row = [...document.querySelectorAll(".cm-cart-row")].find(
                                (r) => r.querySelector(".cm-cart-name").textContent.trim() === ${q(productB.name)},
                            );
                            row.querySelectorAll(".cm-qty-btn")[${which === "plus" ? 1 : 0}].click();
                        })()`);
                    const settled = (quantity) =>
                        page.until(
                            `(() => {
                                const row = [...document.querySelectorAll(".cm-cart-row")].find(
                                    (r) => r.querySelector(".cm-cart-name").textContent.trim() === ${q(productB.name)},
                                );
                                return row.querySelector(".cm-qty-value").textContent.trim() === ${q(String(quantity))} &&
                                    [...document.querySelectorAll(".cm-cart-row .cm-qty-btn")].every((b, i) => !b.disabled || b.getAttribute("aria-label").startsWith("Decrease"));
                            })()`,
                            `line B to show ${quantity} with the steppers enabled again`,
                            10000,
                        );
                    const sumOf = (cart, key) => cart.cartItems.reduce((n, i) => n + i[key], 0);
                    const patchesSince = (from) =>
                        net.requests
                            .slice(from)
                            .filter((r) => r.method === "PATCH" && r.url === patchUrl);
                    const rowB = (v) => v.rows.find((row) => row.name === productB.name);
                    const asShown = (cart) => ({
                        quantity: String(lineB(cart).quantity),
                        subtotal: usd.format(lineB(cart).subtotal),
                        summary: expectedSummary(cart, Boolean(failC)),
                        badge: String(sumOf(cart, "quantity")),
                    });

                    pauser =
                        pauser ?? (await pausePatches(state, `${base}/cart/update-cart-quantity*`));
                    const beforeCart = await currentCart();
                    const plusMark = net.requests.length;

                    // 1 -> 2: hold the PATCH and look at the page while it runs.
                    pauser.hold();
                    await stepB("plus");
                    await pauser.paused();
                    const running = await view();
                    check(
                        "while the PATCH is paused every stepper button is disabled and B still shows 1 (no guess before the answer)",
                        running.allOff && rowB(running).quantity === "1",
                        JSON.stringify({
                            allOff: running.allOff,
                            quantity: rowB(running).quantity,
                        }),
                    );
                    pauser.release();
                    await settled(2);
                    const afterPlus = await view();
                    const cartPlus = await currentCart();
                    const wantPlus = asShown(cartPlus);
                    const sentPlus = patchesSince(plusMark);
                    check(
                        "after the answer B shows 2 and every stepper button is enabled again",
                        rowB(afterPlus).quantity === "2" && afterPlus.allOn,
                        JSON.stringify({
                            quantity: rowB(afterPlus).quantity,
                            allOn: afterPlus.allOn,
                        }),
                    );
                    check(
                        "server did the maths: B subtotal = 2 x 24.5 and totalPrice = the sum of the subtotals",
                        near(lineB(cartPlus).subtotal, 2 * PRICE_B) &&
                            near(
                                cartPlus.totalPrice,
                                cartPlus.cartItems.reduce((n, i) => n + i.subtotal, 0),
                            ),
                        JSON.stringify({
                            subtotal: lineB(cartPlus).subtotal,
                            total: cartPlus.totalPrice,
                        }),
                    );
                    check(
                        "row quantity, row subtotal, TOTAL, Items and the nav badge equal GET /cart/get-cart (formatted)",
                        rowB(afterPlus).subtotal === wantPlus.subtotal &&
                            JSON.stringify(afterPlus.summary) ===
                                JSON.stringify(wantPlus.summary) &&
                            afterPlus.badge === wantPlus.badge,
                        JSON.stringify({
                            row: rowB(afterPlus).subtotal,
                            summary: afterPlus.summary,
                            badge: afterPlus.badge,
                            want: wantPlus,
                        }),
                    );
                    check(
                        "ECA-21: after + B's row shows usd(2 x GET /products/:id price) == usd(GET /cart/get-cart subtotal); A's row is still usd(3 x its price)",
                        rowB(afterPlus).subtotal === usd.format(2 * PRICE_B) &&
                            rowB(afterPlus).subtotal === usd.format(lineB(cartPlus).subtotal) &&
                            afterPlus.rows[0].subtotal === usd.format(3 * PRICE) &&
                            /^\$\d{1,3}(,\d{3})*\.\d{2}$/.test(rowB(afterPlus).subtotal),
                        JSON.stringify({
                            b: rowB(afterPlus).subtotal,
                            a: afterPlus.rows[0].subtotal,
                        }),
                    );
                    check(
                        "the other lines (A x3, C x4) show what the server has, unchanged by the click",
                        afterPlus.rows.every((row, i) => {
                            const line = cartPlus.cartItems[i];
                            if (row.name === productB.name) return true;
                            const was = beforeCart.cartItems[i];
                            // ECA-30R2: the row that cannot load shows no quantity or subtotal; the server's line is unchanged.
                            const shown =
                                row.quantity === null
                                    ? row.subtotal === null
                                    : row.quantity === String(line.quantity) &&
                                      row.subtotal === usd.format(line.subtotal);
                            return (
                                shown &&
                                line.quantity === was.quantity &&
                                line.subtotal === was.subtotal
                            );
                        }) && afterPlus.rows.length === 3,
                        JSON.stringify(afterPlus.rows.map((row) => [row.quantity, row.subtotal])),
                    );
                    let sentBody = null;
                    try {
                        sentBody = JSON.parse(sentPlus[0]?.postData ?? "null");
                    } catch {
                        sentBody = null;
                    }
                    check(
                        "browser: one click = exactly one PATCH /cart/update-cart-quantity with body { productId, newQuantity: 2 } (whole JSON number)",
                        sentPlus.length === 1 &&
                            sentBody !== null &&
                            Object.keys(sentBody).sort().join() === "newQuantity,productId" &&
                            sentBody.productId === productB._id &&
                            sentBody.newQuantity === 2,
                        JSON.stringify({ count: sentPlus.length, body: sentBody }),
                    );
                    const answerPlus = net.responses.find(
                        (r) => r.url === patchUrl && r.type !== "Preflight",
                    );
                    check(
                        "browser: the PATCH answered 200",
                        answerPlus?.status === 200,
                        `status ${answerPlus?.status}`,
                    );
                    check(
                        "focus is back on B's + button after the answer; button names carry the product name; no visible QUANTITY label in rows",
                        afterPlus.active === `Increase quantity of ${productB.name}` &&
                            afterPlus.rows.every(
                                (row) =>
                                    // ECA-30R2: the row that cannot load has no stepper.
                                    row.labels[0] === null ||
                                    (row.labels[0].startsWith("Decrease quantity of ") &&
                                        row.labels[1].startsWith("Increase quantity of ")),
                            ) &&
                            !afterPlus.labelVisible,
                        JSON.stringify({
                            active: afterPlus.active,
                            labelVisible: afterPlus.labelVisible,
                        }),
                    );
                    check(
                        "stepper buttons are 44px+ in both directions, no sideways scroll, TOTAL line uses tabular numbers and the Border token",
                        afterPlus.smallest >= 44 &&
                            afterPlus.overflow <= 0 &&
                            afterPlus.totalFont.includes("tabular-nums") &&
                            afterPlus.totalBorder === rgb(TOKENS[theme].border),
                        JSON.stringify({
                            smallest: afterPlus.smallest,
                            overflow: afterPlus.overflow,
                            font: afterPlus.totalFont,
                            border: afterPlus.totalBorder,
                        }),
                    );
                    screenshots.push(await shot(`cart-quantity-${theme}-${width}`, { full: true }));
                    // Row subtotals on the page (the C row shows none) + C's server subtotal = the server's totalPrice.
                    const rowCents = (v) =>
                        v.rows.reduce(
                            (n, row) => n + (row.subtotal ? toCents(dollars(row.subtotal)) : 0),
                            0,
                        );
                    const cCents = (cart) =>
                        toCents(
                            cart.cartItems.find((i) => i.productId === productC._id)?.subtotal ?? 0,
                        );
                    check(
                        "ECA-22 + ECA-30R2: after + (one PATCH, 200) TOTAL stays a dash (C cannot load); the server's totalPrice == the first one + one B price == the DOM row subtotals + C's server subtotal; TOTAL did not move while the PATCH was paused",
                        answerPlus?.status === 200 &&
                            sentPlus.length === 1 &&
                            afterPlus.summary[3] === expectedSummary(cartPlus, Boolean(failC))[3] &&
                            toCents(cartPlus.totalPrice) ===
                                toCents(cart0.totalPrice) + toCents(PRICE_B) &&
                            toCents(cartPlus.totalPrice) ===
                                rowCents(afterPlus) + cCents(cartPlus) &&
                            running.summary[3] === geo0.total,
                        JSON.stringify({
                            paused: running.summary[3],
                            before: geo0.total,
                            after: afterPlus.summary[3],
                            server: cartPlus.totalPrice,
                            rows: rowCents(afterPlus),
                        }),
                    );
                    screenshots.push(
                        await shot(`cart-total-changed-${theme}-${width}`, { full: true }),
                    );
                    screenshots.push(
                        await shot(`cart-subtotal-changed-${theme}-${width}`, { full: true }),
                    );

                    // 2 -> 1: the - button; at 1 it is disabled and a click sends nothing.
                    const minusMark = net.requests.length;
                    await stepB("minus");
                    await settled(1);
                    const afterMinus = await view();
                    const cartMinus = await currentCart();
                    const wantMinus = asShown(cartMinus);
                    check(
                        "- takes B back to 1; row, subtotal, TOTAL, Items and badge equal GET /cart/get-cart; one PATCH with newQuantity 1",
                        rowB(afterMinus).quantity === "1" &&
                            lineB(cartMinus).quantity === 1 &&
                            rowB(afterMinus).subtotal === wantMinus.subtotal &&
                            JSON.stringify(afterMinus.summary) ===
                                JSON.stringify(wantMinus.summary) &&
                            afterMinus.badge === wantMinus.badge &&
                            patchesSince(minusMark).length === 1 &&
                            JSON.parse(patchesSince(minusMark)[0].postData).newQuantity === 1,
                        JSON.stringify({
                            row: rowB(afterMinus),
                            summary: afterMinus.summary,
                            badge: afterMinus.badge,
                        }),
                    );
                    check(
                        "ECA-21: after - B's row shows usd(1 x its price) == usd(GET /cart/get-cart subtotal); A's row is unchanged",
                        rowB(afterMinus).subtotal === usd.format(PRICE_B) &&
                            rowB(afterMinus).subtotal === usd.format(lineB(cartMinus).subtotal) &&
                            afterMinus.rows[0].subtotal === usd.format(3 * PRICE),
                        JSON.stringify({
                            b: rowB(afterMinus).subtotal,
                            a: afterMinus.rows[0].subtotal,
                        }),
                    );
                    check(
                        "ECA-22 + ECA-30R2: after - TOTAL is still the dash == the first TOTAL; the server's totalPrice is back to the first one == the DOM row subtotals + C's server subtotal",
                        afterMinus.summary[3] === geo0.total &&
                            afterMinus.summary[3] ===
                                expectedSummary(cartMinus, Boolean(failC))[3] &&
                            toCents(cartMinus.totalPrice) === toCents(cart0.totalPrice) &&
                            toCents(cartMinus.totalPrice) ===
                                rowCents(afterMinus) + cCents(cartMinus),
                        JSON.stringify({
                            first: geo0.total,
                            after: afterMinus.summary[3],
                            server: cartMinus.totalPrice,
                        }),
                    );
                    check(
                        "at 1 the - button is disabled and focus moved to + (a disabled button cannot keep it)",
                        rowB(afterMinus).minusOff &&
                            afterMinus.active === `Increase quantity of ${productB.name}`,
                        JSON.stringify({
                            minusOff: rowB(afterMinus).minusOff,
                            active: afterMinus.active,
                        }),
                    );
                    const idleMark = net.requests.length;
                    await stepB("minus");
                    await sleep(600);
                    check(
                        "clicking the disabled - at 1 sends no PATCH and B stays 1",
                        patchesSince(idleMark).length === 0 && rowB(await view()).quantity === "1",
                        `patches ${patchesSince(idleMark).length}`,
                    );

                    // Error: the line is removed behind the page's back, then + is clicked.
                    const removed = await fetch(`${base}/cart/${productB._id}/remove-from-cart`, {
                        method: "PATCH",
                        headers: as(shopperAuth.token),
                    });
                    const stale = await view();
                    const wantError = await said(
                        await patchLine({ productId: productB._id, newQuantity: 2 }),
                    );
                    const errorMark = net.requests.length;
                    await stepB("plus");
                    await page.until(
                        `!!document.querySelector('.cm-cart-row [role="alert"]') && [...document.querySelectorAll(".cm-cart-row .cm-qty-btn")].every((b, i) => !b.disabled || b.getAttribute("aria-label").startsWith("Decrease"))`,
                        "the row error to show",
                        10000,
                    );
                    const errored = await view();
                    const answerError = net.responses.find(
                        (r) => r.url === patchUrl && r.type !== "Preflight" && r.status === 404,
                    );
                    check(
                        "API: B was removed through remove-from-cart (200) while the page still showed it",
                        removed.status === 200 && rowB(stale).quantity === "1",
                        `remove ${removed.status}`,
                    );
                    check(
                        "+ on the removed line: the browser PATCH answered 404 and the row shows the server's text, under that row only",
                        answerError?.status === 404 &&
                            wantError.status === 404 &&
                            rowB(errored).error === wantError.text &&
                            rowB(errored).error === "Item not found in cart" &&
                            errored.rows.filter((row) => row.error).length === 1,
                        JSON.stringify({ shown: rowB(errored).error, server: wantError }),
                    );
                    check(
                        "after the error B still shows 1, its subtotal, TOTAL, Items and the badge are unchanged, + enabled on every row (- only at 1), one PATCH sent",
                        rowB(errored).quantity === "1" &&
                            rowB(errored).subtotal === rowB(stale).subtotal &&
                            JSON.stringify(errored.summary) === JSON.stringify(stale.summary) &&
                            errored.badge === stale.badge &&
                            errored.rows.every(
                                (row) =>
                                    row.plusOff === null ||
                                    (!row.plusOff && row.minusOff === (row.quantity === "1")),
                            ) &&
                            patchesSince(errorMark).length === 1,
                        JSON.stringify({
                            row: rowB(errored),
                            badge: errored.badge,
                            was: stale.badge,
                        }),
                    );
                    screenshots.push(
                        await shot(`cart-quantity-error-${theme}-${width}`, { full: true }),
                    );
                    check(
                        "ECA-22: after the 404 TOTAL is unchanged until a good answer: the page still shows the TOTAL it had before the click (which includes the removed line)",
                        errored.summary[3] === stale.summary[3] &&
                            stale.summary[3] === geo0.total &&
                            errored.summary[3] === DASH,
                        JSON.stringify({
                            before: stale.summary[3],
                            after: errored.summary[3],
                            first: geo0.total,
                        }),
                    );
                    pauser.close();
                    pauser = null;
                    // ---- ECA-23: REMOVE takes one line out of the cart ----
                    // The ECA-20 error step removed B through the API, so B goes back first. The cart is
                    // then A x3, C x4 and B x1. Order of the removals: C (its row cannot load),
                    // B, then A (the last one).
                    const removeUrlOf = (id) => `${base}/cart/${id}/remove-from-cart`;
                    const removeCallsSince = (from) =>
                        net.requests
                            .slice(from)
                            .filter(
                                (r) => r.method === "PATCH" && r.url.endsWith("/remove-from-cart"),
                            );
                    const answerOf = async (from) => {
                        const until = Date.now() + 8000;
                        while (Date.now() < until) {
                            const got = net.responses
                                .slice(from)
                                .find(
                                    (r) =>
                                        r.type !== "Preflight" &&
                                        r.url.endsWith("/remove-from-cart") &&
                                        r.body !== undefined,
                                );
                            if (got) return { status: got.status, body: JSON.parse(got.body) };
                            await sleep(50);
                        }
                        return null;
                    };
                    const removeApi = async (id, token) => {
                        const res = await fetch(removeUrlOf(id), {
                            method: "PATCH",
                            headers: as(token),
                        });
                        const body = await res.json();
                        return { status: res.status, text: body.error ?? body.message ?? null };
                    };
                    const refused = [
                        ["not an id", "not-an-id", shopperAuth.token, 400, "Invalid product ID"],
                        [
                            "not in the cart",
                            "6650a1b2c3d4e5f6071829fe",
                            shopperAuth.token,
                            404,
                            "Item not found in cart",
                        ],
                        ["the seed admin", productB._id, adminAuth.token, 403, "Action Forbidden"],
                    ];
                    const refusedAnswers = [];
                    for (const [label, id, token] of refused) {
                        refusedAnswers.push([label, await removeApi(id, token)]);
                    }
                    check(
                        "ECA-23 API: remove-from-cart answers 400 `Invalid product ID` for a bad id, 404 `Item not found in cart` for a product not in the cart, 403 for the seed admin (server text)",
                        refused.every(
                            ([label, , , status, message], i) =>
                                refusedAnswers[i][0] === label &&
                                refusedAnswers[i][1].status === status &&
                                refusedAnswers[i][1].text === message,
                        ),
                        JSON.stringify(refusedAnswers),
                    );
                    const readded = await fetch(`${base}/cart/add-to-cart`, {
                        method: "POST",
                        headers: as(shopperAuth.token),
                        body: JSON.stringify({
                            productId: productB._id,
                            quantity: 1,
                            subtotal: PRICE_B,
                        }),
                    });
                    const cartR0 = await currentCart();
                    check(
                        "ECA-23 API: B is added back (201); the cart now has 3 lines: A x3, C x4, B x1, and the refused calls changed nothing",
                        readded.status === 201 &&
                            cartR0.cartItems.length === 3 &&
                            sumOf(cartR0, "quantity") === 8,
                        JSON.stringify(cartR0.cartItems.map((i) => [i.quantity, i.subtotal])),
                    );

                    const rview = () =>
                        page.run(`(() => {
                            const r = (el) => {
                                const b = el.getBoundingClientRect();
                                return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
                            };
                            const rows = [...document.querySelectorAll(".cm-cart-row")].map((row) => {
                                const rm = row.querySelector(".cm-cart-remove");
                                const cs = getComputedStyle(rm);
                                return {
                                    name: row.querySelector(".cm-cart-name").textContent.trim(),
                                    subtotal: row.querySelector(".cm-cart-subtotal")?.textContent.trim() ?? null,
                                    subRect: row.querySelector(".cm-cart-subtotal") ? r(row.querySelector(".cm-cart-subtotal")) : null,
                                    qtyRect: row.querySelector(".cm-cart-qty") ? r(row.querySelector(".cm-cart-qty")) : null,
                                    stepOff: [...row.querySelectorAll(".cm-qty-btn")].every((b) => b.disabled),
                                    stepOn: [...row.querySelectorAll(".cm-qty-btn")].some((b) => !b.disabled),
                                    error: row.querySelector('[role="alert"]')?.textContent.trim() ?? null,
                                    remove: {
                                        tag: rm.tagName,
                                        type: rm.getAttribute("type"),
                                        label: rm.getAttribute("aria-label"),
                                        text: rm.textContent.trim(),
                                        disabled: rm.disabled,
                                        rect: r(rm),
                                        underline: cs.textDecorationLine,
                                        color: cs.color,
                                        transform: cs.textTransform,
                                    },
                                };
                            });
                            const sum = document.querySelector(".cm-cart-summary");
                            const banner = document.querySelector(".cm-cart-page > .cm-removed");
                            const layout = document.querySelector(".cm-cart-layout");
                            const list = document.querySelector(".cm-cart-list");
                            const empty = document.querySelector(".cm-cart-empty");
                            return {
                                rows,
                                summary: sum
                                    ? [...sum.querySelectorAll(".cm-cart-summary-line span")].map((el) => el.textContent.trim())
                                    : null,
                                banner: banner && {
                                    text: banner.textContent.trim().replace(/\\s+/g, " "),
                                    role: banner.getAttribute("role"),
                                    background: getComputedStyle(banner).backgroundColor,
                                    icon: !!banner.querySelector("i.bi-check-circle"),
                                    rect: r(banner),
                                    layoutRect: layout && r(layout),
                                    listRect: list && r(list),
                                    summaryRect: sum && r(sum),
                                },
                                empty: empty && {
                                    title: empty.querySelector(".cm-cart-empty-title")?.textContent.trim(),
                                    text: empty.querySelector(".cm-cart-empty-text")?.textContent.trim(),
                                    link: empty.querySelector("a")?.textContent.trim(),
                                },
                                title: document.querySelector(".cm-cart-title")?.textContent.trim(),
                                badge: document.querySelector(".cm-nav .cm-cart-count")?.textContent.trim() ?? null,
                                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                                active: document.activeElement?.className ?? null,
                            };
                        })()`);
                    const clickRemove = (name) =>
                        page.run(
                            `document.querySelector(${q(`main button[aria-label=${q(`Remove ${name}`)}]`)}).click()`,
                        );
                    await open("/cart", ".cm-cart-row");
                    await page.until(
                        `document.querySelectorAll(".cm-cart-row").length === 3 && [...document.querySelectorAll(".cm-cart-name")].every((el) => el.textContent.trim())`,
                        "three cart rows with names",
                        10000,
                    );
                    const r0 = await rview();
                    const cartRows = r0.rows;
                    const geoOk = (row) => {
                        // ECA-30R2: a row that cannot load has no subtotal or stepper to sit beside.
                        if (!row.subRect) return true;
                        const rm = row.remove.rect;
                        return width >= 768
                            ? rm.l >= row.subRect.r - 1 &&
                                  rm.t < row.subRect.b &&
                                  rm.b > row.subRect.t
                            : rm.t >= row.qtyRect.b - 1 && Math.abs(rm.l - row.qtyRect.l) <= 8;
                    };
                    check(
                        "ECA-23: every row has a REMOVE button (type button, text Remove, aria-label `Remove <name>`; `Remove Couldn't load this item` for C)",
                        cartRows.length === 3 &&
                            cartRows.every(
                                (row) =>
                                    row.remove.tag === "BUTTON" &&
                                    row.remove.type === "button" &&
                                    row.remove.text === "Remove" &&
                                    row.remove.label === `Remove ${row.name}`,
                            ) &&
                            cartRows.some((row) => row.remove.label === `Remove ${LOAD_FAILED}`),
                        JSON.stringify(cartRows.map((row) => row.remove.label)),
                    );
                    check(
                        width >= 768
                            ? "ECA-23: at this width REMOVE is right of the row subtotal, on its line (Figma 20:4773)"
                            : "ECA-23: at this width REMOVE is under the stepper, left aligned (Figma 20:5037)",
                        cartRows.every(geoOk),
                        JSON.stringify(
                            cartRows.map((row) => ({
                                remove: row.remove.rect,
                                subtotal: row.subRect,
                                qty: row.qtyRect,
                            })),
                        ),
                    );
                    check(
                        "ECA-23: REMOVE has a hit area of at least 44x44, is underlined, uppercase and in the Text Muted token; nothing scrolls sideways",
                        cartRows.every(
                            (row) =>
                                row.remove.rect.w >= 44 &&
                                row.remove.rect.h >= 44 &&
                                row.remove.underline.includes("underline") &&
                                row.remove.transform === "uppercase" &&
                                row.remove.color === rgb(TOKENS[theme].muted),
                        ) && r0.overflow <= 0,
                        JSON.stringify({
                            color: cartRows[0].remove.color,
                            want: rgb(TOKENS[theme].muted),
                            size: [cartRows[0].remove.rect.w, cartRows[0].remove.rect.h],
                            overflow: r0.overflow,
                        }),
                    );
                    screenshots.push(await shot(`cart-remove-${theme}-${width}`, { full: true }));

                    // -- ECA-30R2 AC1: while C cannot load, Items and TOTAL are dashes and CHECK OUT is held --
                    const cartBefore1 = await currentCart();
                    const sumBefore1 = cartBefore1.totalPrice;
                    const dashView = await page.run(`(() => {
                        const sum = document.querySelector(".cm-cart-summary");
                        const btn = sum.querySelector(".cm-cart-checkout");
                        const line = sum.querySelector(".cm-cart-blocked");
                        const c = [...document.querySelectorAll(".cm-cart-row")].find(
                            (r) => r.querySelector(".cm-cart-name").textContent.trim() === ${q(LOAD_FAILED)},
                        );
                        const well = c.querySelector(".cm-cart-well");
                        return {
                            summary: [...sum.querySelectorAll(".cm-cart-summary-line span")].map((el) => el.textContent.trim()),
                            dollar: sum.textContent.includes("$"),
                            held: !!btn && btn.disabled,
                            line: line?.textContent.trim() ?? null,
                            lineColor: line ? getComputedStyle(line).color : null,
                            cStepper: !!c.querySelector(".cm-qty"),
                            cSubtotal: !!c.querySelector(".cm-cart-subtotal"),
                            cTin: !!c.querySelector(".cm-tin"),
                            cWell: [Math.round(well.getBoundingClientRect().width), Math.round(well.getBoundingClientRect().height)],
                            cRemove: !c.querySelector(".cm-cart-remove").disabled,
                        };
                    })()`);
                    check(
                        "ECA-30R2 AC1: with C failed, ORDER SUMMARY reads [Items, dash, Total, dash] with no $; the C row is a name, an empty pink tile and REMOVE (no tin, stepper or subtotal); CHECK OUT is disabled with `Remove unavailable items to check out.` in the Text colour",
                        JSON.stringify(dashView.summary) ===
                            JSON.stringify(expectedSummary(cartBefore1, true)) &&
                            !dashView.dollar &&
                            dashView.held &&
                            dashView.line === "Remove unavailable items to check out." &&
                            dashView.lineColor === rgb(TOKENS[theme].text) &&
                            !dashView.cStepper &&
                            !dashView.cSubtotal &&
                            !dashView.cTin &&
                            dashView.cWell[0] > 0 &&
                            dashView.cWell[0] === dashView.cWell[1] &&
                            dashView.cRemove,
                        JSON.stringify(dashView),
                    );
                    check(
                        "ECA-30R2 AC1: the server still answers GET /cart/get-cart 200 with a real totalPrice, so the dash is the client's choice",
                        cartBefore1.cartItems.length === 3 &&
                            Number.isFinite(cartBefore1.totalPrice) &&
                            cartBefore1.totalPrice > 0,
                        String(cartBefore1.totalPrice),
                    );
                    screenshots.push(
                        await shot(`cart-summary-dash-${theme}-${width}`, { full: true }),
                    );

                    // -- 1: C (its row says Couldn't load this item), with the PATCH held --
                    const removePauser = await pausePatches(
                        state,
                        `${base}/cart/*/remove-from-cart`,
                    );
                    let r1;
                    let after1;
                    let got1;
                    let cart1;
                    let mark1;
                    try {
                        mark1 = net.requests.length;
                        removePauser.hold();
                        await clickRemove(LOAD_FAILED);
                        await removePauser.paused();
                        r1 = await rview();
                        // A second click and a click on another REMOVE while the PATCH is held.
                        await page.run(
                            `document.querySelector(${q(`main button[aria-label=${q(`Remove ${LOAD_FAILED}`)}]`)}).click()`,
                        );
                        await clickRemove(productB.name);
                        await sleep(400);
                        check(
                            "ECA-23: while the PATCH is paused every REMOVE and stepper button is disabled, no row has gone, TOTAL and the badge are unchanged, and a second click sends no second PATCH",
                            removeCallsSince(mark1).length === 1 &&
                                r1.rows.length === 3 &&
                                r1.rows.every((row) => row.remove.disabled && row.stepOff) &&
                                r1.summary[3] === r0.summary[3] &&
                                r1.badge === r0.badge,
                            JSON.stringify({
                                patches: removeCallsSince(mark1).length,
                                disabled: r1.rows.map((row) => [row.remove.disabled, row.stepOff]),
                                total: r1.summary[3],
                                badge: r1.badge,
                            }),
                        );
                        check(
                            "ECA-23: no GET /cart/get-cart was sent before the PATCH answered",
                            net.requests
                                .slice(mark1)
                                .filter((r) => r.url === `${base}/cart/get-cart`).length === 0,
                            "none before the answer",
                        );
                        removePauser.release();
                        await page.until(
                            `document.querySelectorAll(".cm-cart-row").length === 2 && !document.querySelector(".cm-cart-remove").disabled`,
                            "the unknown row to go",
                            10000,
                        );
                        await sleep(300);
                    } finally {
                        removePauser.close();
                    }
                    after1 = await rview();
                    failC.close();
                    failC = null;
                    got1 = await answerOf(mark1);
                    cart1 = await currentCart();
                    const sentRemove1 = removeCallsSince(mark1);
                    const remaining1 = cart1.cartItems.reduce((n, i) => n + i.subtotal, 0);
                    check(
                        "ECA-23 AC1: the C line is gone from the page and from GET /cart/get-cart; exactly one PATCH /cart/<id>/remove-from-cart, answered 200 `Item removed from cart successfully`",
                        after1.rows.every((row) => row.name !== LOAD_FAILED) &&
                            !cart1.cartItems.some((i) => i.productId === productC._id) &&
                            cartBefore1.cartItems.some((i) => i.productId === productC._id) &&
                            sentRemove1.length === 1 &&
                            sentRemove1[0].url === removeUrlOf(productC._id) &&
                            got1?.status === 200 &&
                            got1.body.message === "Item removed from cart successfully",
                        JSON.stringify({
                            rows: after1.rows.map((row) => row.name),
                            sent: sentRemove1.map((r) => r.url.replace(base, "")),
                            status: got1?.status,
                            message: got1?.body?.message,
                        }),
                    );
                    check(
                        "ECA-23 AC2/AC5 + ECA-30R2 AC2: the dashes are numbers again; TOTAL == usd(PATCH updatedCart.totalPrice) == usd(GET totalPrice) == the sum of the DOM row subtotals == the old TOTAL minus the removed subtotal; Items == the total quantity; the badge follows",
                        got1 &&
                            after1.summary[3] === usd.format(got1.body.updatedCart.totalPrice) &&
                            after1.summary[3] === usd.format(cart1.totalPrice) &&
                            toCents(got1.body.updatedCart.totalPrice) === toCents(remaining1) &&
                            toCents(dollars(after1.summary[3])) ===
                                after1.rows.reduce(
                                    (n, row) => n + toCents(dollars(row.subtotal)),
                                    0,
                                ) &&
                            toCents(dollars(after1.summary[3])) ===
                                toCents(sumBefore1) -
                                    toCents(
                                        cartBefore1.cartItems.find(
                                            (i) => i.productId === productC._id,
                                        ).subtotal,
                                    ) &&
                            totalMoney.test(after1.summary[3]) &&
                            JSON.stringify(after1.summary) ===
                                JSON.stringify(expectedSummary(cart1, false)) &&
                            after1.summary[1] === String(sumOf(cart1, "quantity")) &&
                            after1.badge === String(sumOf(cart1, "quantity")),
                        JSON.stringify({
                            total: after1.summary[3],
                            patch: got1?.body?.updatedCart?.totalPrice,
                            get: cart1.totalPrice,
                            items: after1.summary[1],
                            badge: after1.badge,
                            was: sumBefore1,
                        }),
                    );
                    check(
                        "ECA-23: a row that could not load shows no banner; the focus moved to the page heading; REMOVE and the steppers are enabled again",
                        after1.banner === null &&
                            String(after1.active).includes("cm-cart-title") &&
                            after1.rows.every((row) => !row.remove.disabled && row.stepOn),
                        JSON.stringify({ banner: after1.banner, active: after1.active }),
                    );

                    // -- 2: B, with a name: the green banner and one row left --
                    const lineBBefore = lineB(cart1);
                    const mark2 = net.requests.length;
                    await clickRemove(productB.name);
                    await page.until(
                        `document.querySelectorAll(".cm-cart-row").length === 1 && !!document.querySelector(".cm-cart-page > .cm-removed")`,
                        "B to go and the banner to show",
                        10000,
                    );
                    await sleep(300);
                    const after2 = await rview();
                    const got2 = await answerOf(mark2);
                    const cart2 = await currentCart();
                    check(
                        "ECA-23 AC1: B is gone from the page and from GET /cart/get-cart; one PATCH to its id, 200; its line is not in updatedCart",
                        after2.rows.every((row) => row.name !== productB.name) &&
                            !cart2.cartItems.some((i) => i.productId === productB._id) &&
                            !!lineBBefore &&
                            removeCallsSince(mark2).length === 1 &&
                            removeCallsSince(mark2)[0].url === removeUrlOf(productB._id) &&
                            got2?.status === 200 &&
                            !got2.body.updatedCart.cartItems.some(
                                (i) => i.productId === productB._id,
                            ),
                        JSON.stringify({
                            rows: after2.rows.map((row) => row.name),
                            status: got2?.status,
                        }),
                    );
                    check(
                        "ECA-23 AC2: TOTAL == usd(PATCH updatedCart.totalPrice) == usd(GET totalPrice) == A's row subtotal; Items and the badge == A's quantity",
                        got2 &&
                            after2.summary[3] === usd.format(got2.body.updatedCart.totalPrice) &&
                            after2.summary[3] === usd.format(cart2.totalPrice) &&
                            after2.summary[3] === after2.rows[0].subtotal &&
                            after2.summary[1] === String(sumOf(cart2, "quantity")) &&
                            after2.badge === String(sumOf(cart2, "quantity")),
                        JSON.stringify({
                            total: after2.summary[3],
                            row: after2.rows[0]?.subtotal,
                            items: after2.summary[1],
                            badge: after2.badge,
                        }),
                    );
                    check(
                        "ECA-23 AC4: the green banner `<name> removed from your cart.` (role status, check icon, Leaf token fill) sits above the list and holds the focus; one row is left",
                        after2.banner?.text === `${productB.name} removed from your cart.` &&
                            after2.banner.role === "status" &&
                            after2.banner.icon &&
                            after2.banner.background === rgb(TOKENS[theme].tertiary) &&
                            String(after2.active).includes("cm-removed") &&
                            after2.rows.length === 1 &&
                            after2.overflow <= 0,
                        JSON.stringify({ banner: after2.banner, active: after2.active }),
                    );
                    {
                        const b = after2.banner?.rect;
                        const lay = after2.banner?.layoutRect;
                        const list = after2.banner?.listRect;
                        const sum = after2.banner?.summaryRect;
                        const near = (x, y) => Math.abs(x - y) <= 1;
                        const spans = !!b && !!lay && near(b.w, lay.w) && near(b.l, lay.l);
                        const above = !!b && !!list && !!sum && b.b <= list.t && b.b <= sum.t;
                        // 1024px and up the summary is a right column; below it sits under the list.
                        const aligned =
                            !!list &&
                            !!sum &&
                            (width >= 1024 ? near(list.t, sum.t) : sum.t >= list.b);
                        check(
                            width >= 1024
                                ? "ECA-23 AC4: at this width the banner spans the whole layout (list + summary) above both columns, and the list top equals the ORDER SUMMARY top (Figma 20:4921)"
                                : "ECA-23 AC4: at this width the banner spans the layout above the list and the summary sits under the list (Figma 20:5181)",
                            spans && above && aligned,
                            JSON.stringify({ banner: b, layout: lay, list, summary: sum }),
                        );
                    }
                    screenshots.push(await shot(`cart-removed-${theme}-${width}`, { full: true }));

                    // -- 3: A, the last line: the empty state in place, no reload --
                    await page.run(
                        `window.__noReload = "still here"; window.__navEntries = performance.getEntriesByType("navigation").length;`,
                    );
                    const mark3 = net.requests.length;
                    await clickRemove(product.name);
                    await page.until(
                        `!!document.querySelector(".cm-cart-empty")`,
                        "the empty state",
                        10000,
                    );
                    await sleep(300);
                    const after3 = await rview();
                    const got3 = await answerOf(mark3);
                    const noReload = await page.run(
                        `({ marker: window.__noReload ?? null, same: window.__navEntries === performance.getEntriesByType("navigation").length })`,
                    );
                    const cart3 = await fetch(`${base}/cart/get-cart`, {
                        headers: as(shopperAuth.token),
                    });
                    const cart3Body = await cart3.json();
                    check(
                        "ECA-23 AC3/AC6: removing the last line shows exactly `Nothing in the bowl yet` and `Your cart is empty.` with KEEP SHOPPING, no rows, no summary, no banner, and the badge is gone",
                        after3.empty?.title === "Nothing in the bowl yet" &&
                            after3.empty.text === "Your cart is empty." &&
                            after3.empty.link === "Keep shopping" &&
                            after3.rows.length === 0 &&
                            after3.summary === null &&
                            after3.banner === null &&
                            after3.badge === null &&
                            after3.overflow <= 0,
                        JSON.stringify({ empty: after3.empty, badge: after3.badge }),
                    );
                    check(
                        "ECA-23 AC6: no reload happened (the window marker survived, the navigation entry count is the same), one PATCH was sent and answered 200 with cartItems [] and totalPrice 0",
                        noReload.marker === "still here" &&
                            noReload.same &&
                            removeCallsSince(mark3).length === 1 &&
                            got3?.status === 200 &&
                            got3.body.updatedCart.cartItems.length === 0 &&
                            got3.body.updatedCart.totalPrice === 0,
                        JSON.stringify({
                            noReload,
                            sent: removeCallsSince(mark3).length,
                            status: got3?.status,
                        }),
                    );
                    check(
                        "ECA-23 AC3: GET /cart/get-cart is 200 with cartItems [] and totalPrice 0 (or 404); the focus moved to the empty heading",
                        ((cart3.status === 200 &&
                            cart3Body.cart.cartItems.length === 0 &&
                            cart3Body.cart.totalPrice === 0) ||
                            cart3.status === 404) &&
                            String(after3.active).includes("cm-cart-empty-title"),
                        JSON.stringify({ status: cart3.status, active: after3.active }),
                    );
                    screenshots.push(
                        await shot(`cart-removed-empty-${theme}-${width}`, { full: true }),
                    );
                    await open("/cart", ".cm-cart-empty");
                    const reloaded = await rview();
                    check(
                        "ECA-23 AC3: after a reload the empty state is still shown",
                        reloaded.empty?.title === "Nothing in the bowl yet" &&
                            reloaded.empty.text === "Your cart is empty." &&
                            reloaded.rows.length === 0 &&
                            reloaded.badge === null,
                        JSON.stringify({ empty: reloaded.empty }),
                    );

                    {
                        // ---- ECA-24: CLEAR CART asks first, then empties the cart ----
                        // The ECA-23 steps left the cart empty (200, cartItems []): the server answers 404
                        // `No items in cart.` to a clear, and the admin is refused.
                        const putsSince = (from) =>
                            net.requests
                                .slice(from)
                                .filter(
                                    (r) =>
                                        r.method === "PUT" &&
                                        r.url === `${base}/cart/clear-cart` &&
                                        r.type !== "Preflight",
                                );
                        const clearApi = async (token) => {
                            const res = await fetch(`${base}/cart/clear-cart`, {
                                method: "PUT",
                                headers: as(token),
                            });
                            const body = await res.json();
                            return { status: res.status, text: body.message ?? body.error ?? null };
                        };
                        const apiCart = async () => {
                            const res = await fetch(`${base}/cart/get-cart`, {
                                headers: as(shopperAuth.token),
                            });
                            return {
                                status: res.status,
                                cart: res.status === 200 ? (await res.json()).cart : null,
                            };
                        };
                        const clearAdmin = await clearApi(adminAuth.token);
                        const clearEmpty = await clearApi(shopperAuth.token);
                        check(
                            "ECA-24 API: PUT /cart/clear-cart is 403 `Action Forbidden` for the seed admin and 404 `No items in cart.` for the shopper's empty cart",
                            clearAdmin.status === 403 &&
                                clearAdmin.text === "Action Forbidden" &&
                                clearEmpty.status === 404 &&
                                clearEmpty.text === "No items in cart.",
                            JSON.stringify({ admin: clearAdmin, empty: clearEmpty }),
                        );
                        // A x2 and B x1 = 3 tins on 2 lines.
                        const addTins = async (p, quantity) =>
                            (
                                await fetch(`${base}/cart/add-to-cart`, {
                                    method: "POST",
                                    headers: as(shopperAuth.token),
                                    body: JSON.stringify({
                                        productId: p._id,
                                        quantity,
                                        subtotal: cents(quantity * p.price),
                                    }),
                                })
                            ).status;
                        const clearAddA = await addTins(product, 2);
                        const clearAddB = await addTins(productB, 1);
                        const filled = await apiCart();
                        check(
                            "ECA-24 API: A x2 and B x1 are added (201); GET /cart/get-cart has 2 lines, total quantity 3",
                            clearAddA === 201 &&
                                clearAddB === 201 &&
                                filled.status === 200 &&
                                filled.cart.cartItems.length === 2 &&
                                sumOf(filled.cart, "quantity") === 3,
                            JSON.stringify({
                                clearAddA,
                                clearAddB,
                                lines: filled.cart?.cartItems?.length,
                            }),
                        );
                        await open("/cart", ".cm-cart-row");
                        await page.until(
                            `[...document.querySelectorAll(".cm-cart-name")].every((el) => el.textContent.trim())`,
                            "the product names",
                            10000,
                        );
                        const clearView = () =>
                            page.run(`(() => {
                            const r = (el) => {
                                if (!el) return null;
                                const b = el.getBoundingClientRect();
                                return { t: b.top, b: b.bottom, l: b.left, r: b.right, w: b.width, h: b.height };
                            };
                            const dlg = document.querySelector('[role="dialog"]');
                            const scrim = document.querySelector(".cm-modal-scrim");
                            const keepBtn = dlg ? [...dlg.querySelectorAll("button")].find((b) => b.textContent.trim().toLowerCase() === "keep items") : null;
                            const goBtn = dlg ? [...dlg.querySelectorAll("button")].find((b) => b.textContent.trim().toLowerCase() === "clear cart") : null;
                            const page = document.querySelector(".cm-cart-clear");
                            const active = document.activeElement;
                            const sum = document.querySelector(".cm-cart-summary");
                            const empty = document.querySelector(".cm-cart-empty");
                            return {
                                overflow: document.documentElement.scrollWidth - window.innerWidth,
                                rows: document.querySelectorAll(".cm-cart-row").length,
                                badge: document.querySelector(".cm-nav .cm-cart-count")?.textContent.trim() ?? null,
                                summary: sum ? [...sum.querySelectorAll(".cm-cart-summary-line span")].map((el) => el.textContent.trim()) : null,
                                pageButton: page ? { text: page.textContent.trim(), rect: r(page), color: getComputedStyle(page).color, upper: getComputedStyle(page).textTransform, disabled: page.disabled, inSummary: !!sum && sum.contains(page) } : null,
                                dialog: dlg ? {
                                    role: dlg.getAttribute("role"),
                                    modal: dlg.getAttribute("aria-modal"),
                                    title: document.getElementById(dlg.getAttribute("aria-labelledby"))?.textContent.trim() ?? null,
                                    titleUpper: getComputedStyle(document.getElementById(dlg.getAttribute("aria-labelledby"))).textTransform,
                                    text: dlg.querySelector(".cm-confirm-text")?.textContent.trim() ?? null,
                                    buttons: [...dlg.querySelectorAll("button")].map((b) => b.textContent.trim()),
                                    hasClose: !!dlg.querySelector(".cm-modal-close"),
                                    rect: r(dlg),
                                    bg: getComputedStyle(dlg).backgroundColor,
                                    radius: getComputedStyle(dlg).borderTopLeftRadius,
                                    scrimBg: getComputedStyle(scrim).backgroundColor,
                                    scrimFixed: getComputedStyle(scrim).position,
                                    keep: keepBtn ? { rect: r(keepBtn), disabled: keepBtn.disabled, secondary: keepBtn.classList.contains("btn-secondary") } : null,
                                    go: goBtn ? { rect: r(goBtn), disabled: goBtn.disabled, primary: goBtn.classList.contains("btn-primary") } : null,
                                    focusInside: dlg.contains(active),
                                    focusIsKeep: active === keepBtn,
                                    bodyOverflow: document.body.style.overflow,
                                } : null,
                                active: active ? active.className || active.tagName : null,
                                activeIsClear: active === page,
                                empty: empty ? { title: empty.querySelector(".cm-cart-empty-title")?.textContent.trim(), text: empty.querySelector(".cm-cart-empty-text")?.textContent.trim() } : null,
                                alert: document.querySelector(".cm-cart-page .cm-error")?.textContent.trim() ?? null,
                            };
                        })()`);
                        const focusClear = () =>
                            page.run(`document.querySelector(".cm-cart-clear").focus()`);
                        const openDialog = async () => {
                            await focusClear();
                            await page.run(`document.querySelector(".cm-cart-clear").click()`);
                            await page.until(
                                `!!document.querySelector('[role="dialog"]')`,
                                "the dialog",
                                5000,
                            );
                            await sleep(200);
                        };
                        const pressEsc = () =>
                            page.run(
                                `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`,
                            );
                        const putMark = net.requests.length;
                        const c0 = await clearView();
                        check(
                            "ECA-24: the summary has a CLEAR CART text button (44px+ hit area, uppercase, Text Muted token), under TOTAL inside the card; no dialog yet",
                            c0.pageButton?.text.toLowerCase() === "clear cart" &&
                                c0.pageButton.inSummary &&
                                c0.pageButton.rect.h >= 44 &&
                                c0.pageButton.rect.w >= 44 &&
                                c0.pageButton.upper === "uppercase" &&
                                c0.pageButton.color === rgb(TOKENS[theme].muted) &&
                                c0.dialog === null &&
                                c0.badge === "3" &&
                                c0.rows === 2,
                            JSON.stringify(c0.pageButton),
                        );
                        await openDialog();
                        const c1 = await clearView();
                        const d1 = c1.dialog;
                        check(
                            "ECA-24 AC5: CLEAR CART opens a modal dialog (role dialog, aria-modal) titled `Clear your cart?` (uppercase heading) with `This removes all 3 items.` (3 = total quantity on 2 lines) and exactly KEEP ITEMS + CLEAR CART, no close x",
                            d1 &&
                                d1.role === "dialog" &&
                                d1.modal === "true" &&
                                d1.title === "Clear your cart?" &&
                                d1.titleUpper === "uppercase" &&
                                d1.text === "This removes all 3 items." &&
                                JSON.stringify(d1.buttons) ===
                                    JSON.stringify(["Keep items", "Clear cart"]) &&
                                !d1.hasClose &&
                                c1.rows === 2,
                            JSON.stringify({
                                title: d1?.title,
                                text: d1?.text,
                                buttons: d1?.buttons,
                            }),
                        );
                        check(
                            "ECA-24 AC5: focus moved inside the dialog, to KEEP ITEMS; body scroll is locked; no request has been sent",
                            d1 &&
                                d1.focusInside &&
                                d1.focusIsKeep &&
                                d1.bodyOverflow === "hidden" &&
                                putsSince(putMark).length === 0,
                            JSON.stringify({
                                inside: d1?.focusInside,
                                keep: d1?.focusIsKeep,
                                active: c1.active,
                            }),
                        );
                        const scrimAlpha = /0\.4\b/.test(d1?.scrimBg ?? "");
                        const cardW = d1?.rect.w;
                        const sameRow = d1 && Math.abs(d1.keep.rect.t - d1.go.rect.t) < 2;
                        const rightAligned = d1 && Math.abs(d1.rect.r - 40 - d1.go.rect.r) <= 2;
                        check(
                            "ECA-24 AC4: the card sits on a 40% Primary Deep scrim (fixed), Surface fill, XL radius, buttons 44px+ high: KEEP ITEMS outlined (secondary) + CLEAR CART primary",
                            d1 &&
                                d1.scrimFixed === "fixed" &&
                                scrimAlpha &&
                                d1.bg === rgb(TOKENS[theme].surface) &&
                                parseFloat(d1.radius) >= 16 &&
                                d1.keep.secondary &&
                                d1.go.primary &&
                                d1.keep.rect.h >= 44 &&
                                d1.go.rect.h >= 44 &&
                                c1.overflow <= 0,
                            JSON.stringify({
                                scrim: d1?.scrimBg,
                                bg: d1?.bg,
                                radius: d1?.radius,
                                overflow: c1.overflow,
                            }),
                        );
                        check(
                            width >= 768
                                ? "ECA-24 AC4: at this width the card is 480px wide and the buttons sit on one line, right aligned (Figma 20:4984)"
                                : "ECA-24 AC4: at this width the card fits the screen and the two buttons sit side by side (Figma 20:5242)",
                            d1 &&
                                sameRow &&
                                (width >= 768
                                    ? Math.abs(cardW - 480) <= 1 && rightAligned
                                    : cardW <= width - 16 && d1.keep.rect.r <= d1.go.rect.l),
                            JSON.stringify({
                                card: d1?.rect,
                                keep: d1?.keep.rect,
                                go: d1?.go.rect,
                            }),
                        );
                        screenshots.push(
                            await shot(`cart-clear-confirm-${theme}-${width}`, { full: true }),
                        );

                        // Esc closes; the focus goes back to the page's CLEAR CART button.
                        await pressEsc();
                        await page.until(
                            `!document.querySelector('[role="dialog"]')`,
                            "Esc to close the dialog",
                            5000,
                        );
                        await sleep(200);
                        const c2 = await clearView();
                        check(
                            "ECA-24 AC1/AC5: Esc closes the dialog, focus is back on CLEAR CART, body scroll is released, both lines are still on the page, no request sent",
                            c2.dialog === null &&
                                c2.activeIsClear &&
                                c2.rows === 2 &&
                                putsSince(putMark).length === 0,
                            JSON.stringify({ active: c2.active, rows: c2.rows }),
                        );
                        // Reopen and press KEEP ITEMS.
                        await openDialog();
                        await page.run(
                            `[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim().toLowerCase() === "keep items").click()`,
                        );
                        await page.until(
                            `!document.querySelector('[role="dialog"]')`,
                            "KEEP ITEMS to close the dialog",
                            5000,
                        );
                        await sleep(200);
                        const c3 = await clearView();
                        const kept = await apiCart();
                        check(
                            "ECA-24 AC1: KEEP ITEMS closes the dialog and returns focus to CLEAR CART; no PUT was sent; the page still shows 2 rows, Items 3, badge 3, the same TOTAL; GET /cart/get-cart still has the same 2 lines, quantity 3",
                            c3.dialog === null &&
                                c3.activeIsClear &&
                                putsSince(putMark).length === 0 &&
                                c3.rows === 2 &&
                                c3.summary?.[1] === "3" &&
                                c3.summary?.[3] === c0.summary?.[3] &&
                                c3.badge === "3" &&
                                kept.status === 200 &&
                                kept.cart.cartItems.length === 2 &&
                                sumOf(kept.cart, "quantity") === 3 &&
                                kept.cart.totalPrice === filled.cart.totalPrice,
                            JSON.stringify({
                                puts: putsSince(putMark).length,
                                rows: c3.rows,
                                summary: c3.summary,
                                badge: c3.badge,
                                server: kept.cart?.totalPrice,
                            }),
                        );

                        // Confirm with the PUT held: both dialog buttons are disabled while it runs.
                        await openDialog();
                        const putPauser = await pausePatches(
                            state,
                            `${base}/cart/clear-cart*`,
                            "PUT",
                        );
                        try {
                            putPauser.hold();
                            const mark4 = net.requests.length;
                            await page.run(
                                `[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim().toLowerCase() === "clear cart").click()`,
                            );
                            await putPauser.paused();
                            await sleep(300);
                            const c4 = await clearView();
                            // A second click while the request is held sends nothing more.
                            await page.run(
                                `[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim().toLowerCase() === "clear cart").click()`,
                            );
                            await sleep(300);
                            check(
                                "ECA-24 AC6: while the PUT is paused the dialog stays open with both buttons disabled, the page still shows 2 rows and badge 3, and a second click sends no second PUT",
                                c4.dialog !== null &&
                                    c4.dialog.keep.disabled &&
                                    c4.dialog.go.disabled &&
                                    c4.rows === 2 &&
                                    c4.badge === "3" &&
                                    putsSince(mark4).length === 1,
                                JSON.stringify({
                                    rows: c4.rows,
                                    badge: c4.badge,
                                    puts: putsSince(mark4).length,
                                }),
                            );
                            putPauser.release();
                            await page.until(
                                `!!document.querySelector(".cm-cart-empty")`,
                                "the empty state",
                                10000,
                            );
                            await sleep(300);
                            const c5 = await clearView();
                            const answered = net.responses
                                .slice(mark4)
                                .filter(
                                    (r) =>
                                        r.type !== "Preflight" &&
                                        r.url === `${base}/cart/clear-cart`,
                                );
                            const cleared = await apiCart();
                            check(
                                "ECA-24 AC6: exactly one PUT /cart/clear-cart was sent and answered 200",
                                putsSince(mark4).length === 1 &&
                                    answered.length === 1 &&
                                    answered[0].status === 200,
                                JSON.stringify({
                                    puts: putsSince(mark4).length,
                                    answers: answered.map((a) => a.status),
                                }),
                            );
                            check(
                                "ECA-24 AC2/AC3: the dialog is closed; the page shows exactly `Nothing in the bowl yet` and `Your cart is empty.`; no rows, no summary, no CLEAR CART button, no alert; the navbar badge is gone; focus is on the empty heading",
                                c5.dialog === null &&
                                    c5.empty?.title === "Nothing in the bowl yet" &&
                                    c5.empty.text === "Your cart is empty." &&
                                    c5.rows === 0 &&
                                    c5.summary === null &&
                                    c5.pageButton === null &&
                                    c5.alert === null &&
                                    c5.badge === null &&
                                    String(c5.active).includes("cm-cart-empty-title") &&
                                    c5.overflow <= 0,
                                JSON.stringify({
                                    empty: c5.empty,
                                    badge: c5.badge,
                                    active: c5.active,
                                    overflow: c5.overflow,
                                }),
                            );
                            check(
                                "ECA-24 AC2/AC3: GET /cart/get-cart is 200 with cartItems [] and totalPrice 0 (or 404)",
                                (cleared.status === 200 &&
                                    cleared.cart.cartItems.length === 0 &&
                                    cleared.cart.totalPrice === 0) ||
                                    cleared.status === 404,
                                JSON.stringify({
                                    status: cleared.status,
                                    items: cleared.cart?.cartItems?.length,
                                    total: cleared.cart?.totalPrice,
                                }),
                            );
                            screenshots.push(
                                await shot(`cart-cleared-${theme}-${width}`, { full: true }),
                            );
                        } finally {
                            putPauser.close();
                        }
                        await open("/cart", ".cm-cart-empty");
                        const c6 = await clearView();
                        check(
                            "ECA-24 AC2/AC3/AC6: after a reload the cart is still empty, no CLEAR CART button, no badge",
                            c6.empty?.title === "Nothing in the bowl yet" &&
                                c6.rows === 0 &&
                                c6.pageButton === null &&
                                c6.badge === null,
                            JSON.stringify({ empty: c6.empty, badge: c6.badge }),
                        );
                    }

                    {
                        // ---- ECA-25: CHECK OUT places one order, empties the cart, shows ORDER PLACED ----
                        // The ECA-24 steps left the cart empty (200, cartItems []).
                        const checkoutUrl = `${base}/orders/checkout`;
                        const clearUrl = `${base}/cart/clear-cart`;
                        const getUrl = `${base}/cart/get-cart`;
                        const real = (from) =>
                            net.requests.slice(from).filter((r) => r.type !== "Preflight");
                        const postsSince = (from) =>
                            real(from).filter((r) => r.method === "POST" && r.url === checkoutUrl);
                        const putsSince = (from) =>
                            real(from).filter((r) => r.method === "PUT" && r.url === clearUrl);
                        const answersOf = (from, url) =>
                            net.responses
                                .slice(from)
                                .filter((r) => r.type !== "Preflight" && r.url === url)
                                .map((r) => r.status);
                        const apiCall = async (token, method, path) => {
                            const res = await fetch(`${base}${path}`, {
                                method,
                                headers: as(token),
                            });
                            let body = null;
                            try {
                                body = await res.json();
                            } catch {
                                // no body
                            }
                            return { status: res.status, body };
                        };
                        const myOrders = async (token) => {
                            const got = await apiCall(token, "GET", "/orders/my-orders");
                            return {
                                status: got.status,
                                message: got.body?.message ?? null,
                                orders: got.status === 200 ? got.body.orders : [],
                            };
                        };
                        const cartOf = async (token) => {
                            const got = await apiCall(token, "GET", "/cart/get-cart");
                            return {
                                status: got.status,
                                cart: got.status === 200 ? got.body.cart : null,
                            };
                        };
                        const addTo = async (token, p, quantity) =>
                            (
                                await fetch(`${base}/cart/add-to-cart`, {
                                    method: "POST",
                                    headers: as(token),
                                    body: JSON.stringify({
                                        productId: p._id,
                                        quantity,
                                        subtotal: cents(quantity * p.price),
                                    }),
                                })
                            ).status;
                        const newShopper = async (tag) => {
                            const who = {
                                email: `verify-cart-${mark}-${theme}-${tag}@example.com`,
                                password: randomBytes(9).toString("hex"),
                            };
                            const made = await fetch(`${base}/users/register`, {
                                method: "POST",
                                headers: JSON_HEADERS,
                                body: JSON.stringify({
                                    firstName: "Verify",
                                    lastName: "Checkout",
                                    email: who.email,
                                    mobileNo: `09${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`,
                                    password: who.password,
                                }),
                            });
                            const login = await loginToken(who);
                            return { registered: made.status, token: login.token };
                        };
                        const namesLoaded = () =>
                            page.until(
                                `[...document.querySelectorAll(".cm-cart-name")].every((el) => el.textContent.trim())`,
                                "the product names",
                                10000,
                            );
                        const nameOf = (id) => (id === product._id ? product.name : productB.name);
                        const co = () =>
                            page.run(`(() => {
                                const q = (s) => document.querySelector(s);
                                const r = (el) => {
                                    if (!el) return null;
                                    const b = el.getBoundingClientRect();
                                    return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height };
                                };
                                const probe = (prop, name) => {
                                    const d = document.createElement("div");
                                    d.style[prop] = "var(--" + name + ")";
                                    document.body.appendChild(d);
                                    const v = getComputedStyle(d)[prop];
                                    d.remove();
                                    return v;
                                };
                                const text = (el, s) => el.querySelector(s)?.textContent.trim() ?? null;
                                const btn = q(".cm-cart-checkout");
                                const sum = q(".cm-cart-summary");
                                const placed = q(".cm-order-placed");
                                const h1 = placed ? placed.querySelector("h1") : null;
                                const keep = placed ? placed.querySelector("a.btn-primary") : null;
                                const badge = placed ? placed.querySelector(".cm-order-placed-badge") : null;
                                const body = placed ? placed.querySelector(".cm-order-placed-body") : null;
                                const card = placed ? placed.querySelector(".cm-order-placed-card") : null;
                                const amount = placed ? placed.querySelector(".cm-order-placed-amount") : null;
                                const rule = placed ? placed.querySelector(".cm-order-placed-total") : null;
                                return {
                                    overflow: document.documentElement.scrollWidth - window.innerWidth,
                                    path: location.pathname,
                                    badge: q(".cm-nav .cm-cart-count")?.textContent.trim() ?? null,
                                    alert: q(".cm-cart-page .cm-error")?.textContent.trim() ?? null,
                                    rows: document.querySelectorAll(".cm-cart-row").length,
                                    h1: q("h1")?.textContent.trim() ?? null,
                                    emptyTitle: q(".cm-cart-empty-title")?.textContent.trim() ?? null,
                                    emptyText: q(".cm-cart-empty-text")?.textContent.trim() ?? null,
                                    summary: !!sum,
                                    summaryRect: r(sum),
                                    summaryOrder: sum ? [...sum.children].map((c) => [...c.classList].filter((k) => k.startsWith("cm-")).pop()) : null,
                                    controls: [...document.querySelectorAll(".cm-qty-btn, .cm-cart-remove, .cm-cart-clear, .cm-cart-checkout")].map((b) => b.disabled),
                                    button: btn ? {
                                        text: btn.textContent.trim(),
                                        upper: getComputedStyle(btn).textTransform,
                                        rect: r(btn),
                                        primary: btn.classList.contains("btn-primary"),
                                        disabled: btn.disabled,
                                        busy: btn.getAttribute("aria-busy"),
                                        inSummary: !!sum && sum.contains(btn),
                                        bg: getComputedStyle(btn).backgroundColor,
                                    } : null,
                                    placed: placed ? {
                                        title: h1.textContent.trim(),
                                        titleColor: getComputedStyle(h1).color,
                                        text: text(placed, ".cm-order-placed-text"),
                                        lines: [...placed.querySelectorAll(".cm-order-placed-line")].map((li) => [text(li, ".cm-order-placed-name"), text(li, ".cm-order-placed-amount")]),
                                        total: text(placed, ".cm-order-placed-total-value"),
                                        totalLabel: text(placed, ".cm-order-placed-total .label"),
                                        focusOnTitle: document.activeElement === h1,
                                        keep: { text: keep.textContent.trim(), href: keep.getAttribute("href"), rect: r(keep), primary: keep.classList.contains("btn-primary") },
                                        badge: { rect: r(badge), alt: badge.getAttribute("alt"), src: badge.getAttribute("src"), width: badge.naturalWidth, loaded: badge.complete && badge.naturalWidth > 0, bowls: placed.querySelectorAll(".cm-order-placed-bowl, img[src*='hero-bowl']").length },
                                        body: r(body),
                                        panel: r(placed),
                                        card: r(card),
                                        panelBg: getComputedStyle(placed).backgroundColor,
                                        panelRadius: getComputedStyle(placed).borderTopLeftRadius,
                                        panelColor: getComputedStyle(placed).color,
                                        cardBg: getComputedStyle(card).backgroundColor,
                                        cardRadius: getComputedStyle(card).borderTopLeftRadius,
                                        amountFigures: getComputedStyle(amount).fontVariantNumeric,
                                        ruleWidth: getComputedStyle(rule).borderTopWidth,
                                        tokens: {
                                            secondary: probe("backgroundColor", "secondary"),
                                            surface: probe("backgroundColor", "surface"),
                                            onFill: probe("color", "on-fill"),
                                            xl: probe("borderTopLeftRadius", "cm-radius-xl"),
                                            md: probe("borderTopLeftRadius", "cm-radius-md"),
                                        },
                                    } : null,
                                };
                            })()`);
                        const press = () =>
                            page.run(`document.querySelector(".cm-cart-checkout").click()`);
                        let v;

                        // --- API contract first ---
                        const adminOut = await apiCall(adminAuth.token, "POST", "/orders/checkout");
                        const emptyOut = await apiCall(
                            shopperAuth.token,
                            "POST",
                            "/orders/checkout",
                        );
                        const ghost = await newShopper("ghost");
                        const ghostOut = await apiCall(ghost.token, "POST", "/orders/checkout");
                        const none = await myOrders(shopperAuth.token);
                        check(
                            "ECA-25 API: POST /orders/checkout is 403 `Action Forbidden` for the seed admin, 404 `No Items to Checkout.` for a cart with no lines, 404 `Cart not found.` for a shopper with no cart; GET /orders/my-orders is 404 `No orders found` (0 orders) for the fresh shopper",
                            adminOut.status === 403 &&
                                adminOut.body?.message === "Action Forbidden" &&
                                emptyOut.status === 404 &&
                                emptyOut.body?.message === "No Items to Checkout." &&
                                ghost.registered === 201 &&
                                ghostOut.status === 404 &&
                                ghostOut.body?.message === "Cart not found." &&
                                none.status === 404 &&
                                none.message === "No orders found",
                            JSON.stringify({
                                admin: adminOut.status,
                                emptyCart: emptyOut.body?.message,
                                noCart: ghostOut.body?.message,
                                orders: none.message,
                            }),
                        );

                        // --- CHECK OUT in the summary ---
                        const fillCart = async (token) => [
                            await addTo(token, product, 2),
                            await addTo(token, productB, 1),
                        ];
                        const filled = await fillCart(shopperAuth.token);
                        await open("/cart", ".cm-cart-row");
                        await namesLoaded();
                        v = await co();
                        check(
                            "ECA-25: A x2 and B x1 are added (201); the summary has a primary CHECK OUT button (52px, full width of the card, uppercase) between TOTAL and CLEAR CART, enabled",
                            filled.every((s) => s === 201) &&
                                v.button?.text.toLowerCase() === "check out" &&
                                v.button.primary &&
                                v.button.inSummary &&
                                v.button.rect.h >= 44 &&
                                v.button.rect.w >= v.summaryRect.w - 52 &&
                                v.button.upper === "uppercase" &&
                                !v.button.disabled &&
                                v.summaryOrder.indexOf("cm-cart-summary-total") <
                                    v.summaryOrder.indexOf("cm-cart-checkout") &&
                                v.summaryOrder.indexOf("cm-cart-checkout") <
                                    v.summaryOrder.indexOf("cm-cart-clear") &&
                                v.badge === "3",
                            JSON.stringify({
                                added: filled,
                                button: v.button?.rect,
                                order: v.summaryOrder,
                            }),
                        );
                        screenshots.push(
                            await shot(`cart-checkout-${theme}-${width}`, { full: true }),
                        );

                        // --- 404: the cart was emptied behind the page's back ---
                        const mark0 = net.requests.length;
                        const clearedBehind = await apiCall(
                            shopperAuth.token,
                            "PUT",
                            "/cart/clear-cart",
                        );
                        await press();
                        await page.until(
                            `!!document.querySelector(".cm-cart-page .cm-error")`,
                            "the server message",
                            10000,
                        );
                        await sleep(300);
                        v = await co();
                        const noneYet = await myOrders(shopperAuth.token);
                        check(
                            "ECA-25 AC8: with the cart emptied through the API, CHECK OUT shows the server's `No Items to Checkout.` in an alert, no ORDER PLACED, exactly one POST answered 404, no PUT; GET /orders/my-orders is still 0",
                            clearedBehind.status === 200 &&
                                v.alert === "No Items to Checkout." &&
                                v.placed === null &&
                                postsSince(mark0).length === 1 &&
                                answersOf(mark0, checkoutUrl).join() === "404" &&
                                putsSince(mark0).length === 0 &&
                                noneYet.status === 404,
                            JSON.stringify({
                                alert: v.alert,
                                posts: postsSince(mark0).length,
                                answers: answersOf(mark0, checkoutUrl),
                                orders: noneYet.status,
                            }),
                        );
                        await fillCart(shopperAuth.token);
                        await open("/cart", ".cm-cart-row");
                        await namesLoaded();

                        // --- one order: POST held, second click and Enter, release ---
                        const before = await cartOf(shopperAuth.token);
                        const ordersBefore = await myOrders(shopperAuth.token);
                        const postPauser = await pausePatches(
                            state,
                            `${base}/orders/checkout*`,
                            "POST",
                        );
                        const mark1 = net.requests.length;
                        try {
                            postPauser.hold();
                            await press();
                            await postPauser.paused();
                            await sleep(300);
                            const busy = await co();
                            await page.run(`(() => {
                                const b = document.querySelector(".cm-cart-checkout");
                                b.click();
                                b.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
                                b.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
                            })()`);
                            await sleep(400);
                            check(
                                "ECA-25 AC3/AC6: while the POST is paused CHECK OUT, every stepper button, REMOVE and CLEAR CART are disabled (aria-busy on CHECK OUT), the page still shows the rows and badge 3, no ORDER PLACED, no PUT and no GET /cart/get-cart yet; a second click and Enter send no second POST",
                                busy.controls.length === 8 &&
                                    busy.controls.every(Boolean) &&
                                    busy.button.busy === "true" &&
                                    busy.rows === 2 &&
                                    busy.badge === "3" &&
                                    busy.placed === null &&
                                    putsSince(mark1).length === 0 &&
                                    real(mark1).filter((r) => r.url === getUrl).length === 0 &&
                                    postsSince(mark1).length === 1,
                                JSON.stringify({
                                    controls: busy.controls,
                                    busy: busy.button?.busy,
                                    posts: postsSince(mark1).length,
                                }),
                            );
                            postPauser.release();
                            await page.until(
                                `!!document.querySelector(".cm-order-placed")`,
                                "ORDER PLACED",
                                10000,
                            );
                            await sleep(600);
                        } finally {
                            postPauser.close();
                        }
                        v = await co();
                        const seq1 = real(mark1)
                            .filter(
                                (r) =>
                                    (r.method === "POST" && r.url === checkoutUrl) ||
                                    (r.method === "PUT" && r.url === clearUrl) ||
                                    (r.method === "GET" && r.url === getUrl),
                            )
                            .map((r) => `${r.method} ${r.url.replace(base, "")}`);
                        const ordersAfter = await myOrders(shopperAuth.token);
                        const afterCart = await cartOf(shopperAuth.token);
                        const last = ordersAfter.orders.at(-1);
                        check(
                            "ECA-25 AC1/AC6/AC7: exactly one POST /orders/checkout (201), then exactly one PUT /cart/clear-cart (200), then GET /cart/get-cart, in that order",
                            postsSince(mark1).length === 1 &&
                                answersOf(mark1, checkoutUrl).join() === "201" &&
                                putsSince(mark1).length === 1 &&
                                answersOf(mark1, clearUrl).join() === "200" &&
                                seq1.slice(0, 3).join(" | ") ===
                                    "POST /orders/checkout | PUT /cart/clear-cart | GET /cart/get-cart",
                            JSON.stringify(seq1),
                        );
                        check(
                            "ECA-25 AC1: GET /orders/my-orders count went from 0 to 1 (+1 exactly); the order's totalPrice and lines are the cart as it was before CHECK OUT",
                            ordersBefore.orders.length === 0 &&
                                ordersAfter.status === 200 &&
                                ordersAfter.orders.length === ordersBefore.orders.length + 1 &&
                                last.totalPrice === before.cart.totalPrice &&
                                last.productsOrdered.length === before.cart.cartItems.length &&
                                last.productsOrdered.every(
                                    (l, i) =>
                                        l.productId === before.cart.cartItems[i].productId &&
                                        l.quantity === before.cart.cartItems[i].quantity,
                                ),
                            JSON.stringify({
                                before: ordersBefore.orders.length,
                                after: ordersAfter.orders.length,
                                total: last?.totalPrice,
                            }),
                        );
                        check(
                            "ECA-25 AC2: GET /cart/get-cart is 200 with cartItems [] and totalPrice 0 (or 404) after the order; the navbar badge is gone",
                            ((afterCart.status === 200 &&
                                afterCart.cart.cartItems.length === 0 &&
                                afterCart.cart.totalPrice === 0) ||
                                afterCart.status === 404) &&
                                v.badge === null,
                            JSON.stringify({ status: afterCart.status, badge: v.badge }),
                        );
                        const expectLines = before.cart.cartItems.map((i) => [
                            `${nameOf(i.productId)} × ${i.quantity}`,
                            usd.format(i.subtotal),
                        ]);
                        check(
                            "ECA-25 AC4/AC8: the same /cart route shows ORDER PLACED with `Thank you. Your matcha is on its way.`, the ordered lines `<name> × <n>` + subtotal and TOTAL from the cart as it was clicked (equal to GET /cart/get-cart before), no YOUR CART rows or summary, focus on the heading, no alert",
                            v.path === "/cart" &&
                                v.placed?.title.toLowerCase() === "order placed" &&
                                v.placed.text === "Thank you. Your matcha is on its way." &&
                                JSON.stringify(v.placed.lines) === JSON.stringify(expectLines) &&
                                v.placed.total === usd.format(before.cart.totalPrice) &&
                                v.placed.totalLabel.toLowerCase() === "total" &&
                                v.rows === 0 &&
                                !v.summary &&
                                v.placed.focusOnTitle &&
                                v.alert === null,
                            JSON.stringify({
                                title: v.placed?.title,
                                lines: v.placed?.lines,
                                total: v.placed?.total,
                            }),
                        );
                        const P = v.placed;
                        const wide = width >= 992;
                        check(
                            "ECA-25 AC5: ORDER PLACED matches Figma 20:5308 / 20:5351: Sakura panel (theme token) with XL radius and On-fill text, Surface lines card with a Border rule above TOTAL, tabular figures, KEEP SHOPPING primary (/, 44px+); badge beside the text at 1440 and above it at 390; no sideways scroll",
                            P &&
                                P.panelBg === P.tokens.secondary &&
                                P.panelRadius === P.tokens.xl &&
                                P.titleColor === P.tokens.onFill &&
                                P.panelColor === P.tokens.onFill &&
                                P.cardBg === P.tokens.surface &&
                                P.cardRadius === P.tokens.md &&
                                P.ruleWidth === "1px" &&
                                /tabular-nums/.test(P.amountFigures) &&
                                P.keep.primary &&
                                P.keep.href === "/" &&
                                P.keep.text.toLowerCase() === "keep shopping" &&
                                P.keep.rect.h >= 44 &&
                                P.badge.alt === "" &&
                                P.badge.loaded &&
                                (wide
                                    ? P.badge.rect.r <= P.body.l + 1 && P.keep.rect.w < P.card.w
                                    : P.badge.rect.b <= P.body.t + 1 &&
                                      P.keep.rect.w >= P.card.w - 2) &&
                                v.overflow <= 0,
                            JSON.stringify({
                                panelBg: P?.panelBg,
                                panelRadius: P?.panelRadius,
                                badge: P?.badge.rect,
                                body: P?.body,
                                keep: P?.keep.rect,
                                card: P?.card,
                                overflow: v.overflow,
                            }),
                        );
                        screenshots.push(
                            await shot(`cart-order-placed-${theme}-${width}`, { full: true }),
                        );

                        // --- ECA-32 AC1: the swirl badge, not the bowl ---
                        check(
                            "ECA-32 AC1: the panel shows the swirl badge (order-placed-badge-export, 320px file, decorative, loaded) and no bowl; 160px wide below 992px and up to 320px from 992px; beside the text at 1440, above it at 390; no sideways scroll",
                            P.badge.loaded &&
                                P.badge.width === 320 &&
                                P.badge.alt === "" &&
                                /order-placed-badge-export/.test(P.badge.src) &&
                                P.badge.bowls === 0 &&
                                (wide
                                    ? P.badge.rect.w > 160 && P.badge.rect.w <= 320.5
                                    : Math.abs(P.badge.rect.w - 160) <= 1) &&
                                (wide
                                    ? P.badge.rect.r <= P.body.l + 1
                                    : P.badge.rect.b <= P.body.t + 1) &&
                                v.overflow <= 0,
                            JSON.stringify({
                                src: P.badge.src,
                                natural: P.badge.width,
                                rect: P.badge.rect,
                                bowls: P.badge.bowls,
                            }),
                        );

                        // --- ECA-32 AC2/AC3/AC7: heading takes focus with no box; controls keep the ring ---
                        const keyEvent = async (name, shift) => {
                            const m = { Tab: { key: "Tab", code: "Tab", vk: 9 } }[name];
                            for (const type of ["rawKeyDown", "keyUp"])
                                await page.send("Input.dispatchKeyEvent", {
                                    type,
                                    key: m.key,
                                    code: m.code,
                                    windowsVirtualKeyCode: m.vk,
                                    modifiers: shift ? 8 : 0,
                                });
                            await sleep(450);
                        };
                        const focusState = () =>
                            page.run(`(() => {
                                const el = document.activeElement;
                                const d = document.createElement("div");
                                d.style.boxShadow = "var(--rim)";
                                document.body.appendChild(d);
                                const rim = getComputedStyle(d).boxShadow;
                                d.remove();
                                const cs = getComputedStyle(el);
                                return {
                                    tag: el.tagName,
                                    cls: el.className,
                                    href: el.getAttribute("href"),
                                    visible: el.matches(":focus-visible"),
                                    outline: cs.outlineStyle + " " + cs.outlineWidth,
                                    shadow: cs.boxShadow,
                                    rim,
                                    inPanel: !!el.closest(".cm-order-placed"),
                                };
                            })()`);
                        const noBox = (f) =>
                            f.visible &&
                            (f.outline.startsWith("none") || /\s0px$/.test(f.outline)) &&
                            f.shadow === "none";
                        const ring = (f) => f.visible && f.shadow === f.rim && f.shadow !== "none";
                        const initial = P.focusOnTitle;
                        await keyEvent("Tab");
                        const onKeep = await focusState();
                        const seen = [];
                        for (let i = 0; i < 14; i++) {
                            await keyEvent("Tab", true);
                            const f = await focusState();
                            seen.push(f);
                            const hasNav = seen.some(
                                (x) => x.href === "/cart" || /navbar-toggler/.test(x.cls),
                            );
                            if (hasNav && seen.some((x) => /cm-theme-toggle/.test(x.cls))) break;
                            // ECA-33: below 768px the bar holds the cart icon and the menu button; the
                            // switch is inside the closed drawer and is not reachable.
                            if (
                                width < 768 &&
                                seen.some((x) => /cm-cart-link/.test(x.cls)) &&
                                seen.some((x) => /cm-menu-btn/.test(x.cls))
                            )
                                break;
                        }
                        // Below 768px the links sit in the closed drawer: the bar's menu button stands in for
                        // the Cart link, and the cart icon is checked too. The switch is only checked from 768px.
                        const navCart = seen.find(
                            (f) => f.href === "/cart" || /navbar-toggler/.test(f.cls),
                        );
                        const cartIcon = seen.find((f) => /cm-cart-link/.test(f.cls));
                        const toggle = seen.find((f) => /cm-theme-toggle/.test(f.cls));
                        await page.run(`document.querySelector(".cm-order-placed h1").focus()`);
                        const onTitle = await focusState();
                        check(
                            "ECA-32 AC2/AC7: the heading is focused with no key pressed after checkout; after a real Tab and Shift+Tab, h1.focus() matches :focus-visible and shows no outline and no box-shadow",
                            initial === true &&
                                onTitle.tag === "H1" &&
                                /cm-order-placed-title/.test(onTitle.cls) &&
                                noBox(onTitle),
                            JSON.stringify({ initial, onTitle }),
                        );
                        check(
                            "ECA-32 AC3: with the keyboard, KEEP SHOPPING (a.btn-primary), the nav Cart link (the menu button and the cart icon below 768px; the theme switch from 768px) match :focus-visible and keep the paper-cut rim (box-shadow equals var(--rim))",
                            onKeep.tag === "A" &&
                                /btn-primary/.test(onKeep.cls) &&
                                ring(onKeep) &&
                                !!navCart &&
                                ring(navCart) &&
                                (width < 768
                                    ? !!cartIcon && ring(cartIcon)
                                    : !!toggle && ring(toggle)),
                            JSON.stringify({
                                onKeep,
                                navCart: navCart ?? null,
                                cartIcon: cartIcon ?? null,
                                toggle: toggle ?? null,
                                seen: seen.map((f) => f.cls || f.tag),
                            }),
                        );

                        // --- KEEP SHOPPING, then back to the cart ---
                        await page.run(
                            `document.querySelector(".cm-order-placed a.btn-primary").click()`,
                        );
                        await page.until(
                            `location.pathname === "/"`,
                            "KEEP SHOPPING to go home",
                            10000,
                        );
                        await settle(page);
                        const home = await co();
                        await page.run(`document.querySelector('.cm-nav a[href="/cart"]').click()`);
                        await page.until(
                            `location.pathname === "/cart" && !!document.querySelector(".cm-cart-empty")`,
                            "the empty cart",
                            10000,
                        );
                        await settle(page);
                        v = await co();
                        check(
                            "ECA-25 AC2/AC8: KEEP SHOPPING goes to /; opening the cart again shows `Nothing in the bowl yet` / `Your cart is empty.` (no placed state, no rows, no summary, no badge)",
                            home.path === "/" &&
                                v.path === "/cart" &&
                                v.placed === null &&
                                v.emptyTitle === "Nothing in the bowl yet" &&
                                v.emptyText === "Your cart is empty." &&
                                v.rows === 0 &&
                                !v.summary &&
                                v.badge === null,
                            JSON.stringify({
                                home: home.path,
                                empty: v.emptyTitle,
                                badge: v.badge,
                            }),
                        );

                        // --- the clear fails after a good order (1440 light only, its own shopper) ---
                        if (theme === "light" && width >= 1440) {
                            const f = await newShopper("failclear");
                            const filledF = await fillCart(f.token);
                            await page.run(`localStorage.setItem("token", ${q(f.token)})`);
                            await open("/cart", ".cm-cart-row");
                            await namesLoaded();
                            const beforeF = await cartOf(f.token);
                            const ordersF0 = await myOrders(f.token);
                            const putFail = await pausePatches(state, `${clearUrl}*`, "PUT");
                            const markF = net.requests.length;
                            try {
                                putFail.fail();
                                await press();
                                await page.until(
                                    `!!document.querySelector(".cm-order-placed")`,
                                    "ORDER PLACED after the failed clear",
                                    10000,
                                );
                                await sleep(3000);
                            } finally {
                                putFail.close();
                            }
                            v = await co();
                            const ordersF1 = await myOrders(f.token);
                            const afterF = await cartOf(f.token);
                            const seq = real(markF)
                                .filter(
                                    (r) =>
                                        (r.method === "POST" && r.url === checkoutUrl) ||
                                        (r.method === "PUT" && r.url === clearUrl) ||
                                        (r.method === "GET" && r.url === getUrl),
                                )
                                .map((r) => `${r.method} ${r.url.replace(base, "")}`);
                            check(
                                "ECA-25 AC7: with the clear request failed at the network level the page still shows ORDER PLACED with the ordered lines and TOTAL; exactly one POST (201), one PUT attempt, a GET /cart/get-cart after it (the cart is reloaded), and no second POST after 3 s",
                                filledF.every((s) => s === 201) &&
                                    v.placed?.title.toLowerCase() === "order placed" &&
                                    v.placed.total === usd.format(beforeF.cart.totalPrice) &&
                                    v.placed.lines.length === 2 &&
                                    postsSince(markF).length === 1 &&
                                    answersOf(markF, checkoutUrl).join() === "201" &&
                                    putsSince(markF).length === 1 &&
                                    seq.join(" | ") ===
                                        "POST /orders/checkout | PUT /cart/clear-cart | GET /cart/get-cart",
                                JSON.stringify(seq),
                            );
                            check(
                                "ECA-25 AC7: the order exists once (GET /orders/my-orders 0 -> 1); the clear never reached the server, so the reloaded cart still has its 2 lines and the badge shows the server's 3",
                                ordersF0.orders.length === 0 &&
                                    ordersF1.orders.length === 1 &&
                                    afterF.status === 200 &&
                                    afterF.cart.cartItems.length === 2 &&
                                    v.badge === "3",
                                JSON.stringify({
                                    orders: ordersF1.orders.length,
                                    lines: afterF.cart?.cartItems?.length,
                                    badge: v.badge,
                                }),
                            );
                            screenshots.push(
                                await shot(`cart-order-placed-clear-failed-${theme}-${width}`, {
                                    full: true,
                                }),
                            );
                        }
                    }

                    {
                        // ---- ECA-30: unavailable items and max 5 per product ----
                        // Its own shopper. D is the product made unavailable (archived with a reason), C is the
                        // product whose request is failed in the browser, B is the active one.
                        const designCopy = readFileSync(join(root, "DESIGN.md"), "utf8");
                        const COPY = {
                            outOfStock: "Out of stock",
                            discontinued: "Discontinued",
                            notForSale: "Not for sale right now",
                            blocked: "Remove unavailable items to check out.",
                            limit: "Limited supply: max 5",
                            loadFailed: LOAD_FAILED,
                        };
                        const seen = new Set();
                        const note = (...values) => values.forEach((v) => v && seen.add(v));
                        const who = {
                            email: `verify-cart-${mark}-${theme}-supply@example.com`,
                            password: randomBytes(9).toString("hex"),
                        };
                        const registered = await fetch(`${base}/users/register`, {
                            method: "POST",
                            headers: JSON_HEADERS,
                            body: JSON.stringify({
                                firstName: "Verify",
                                lastName: "Supply",
                                email: who.email,
                                mobileNo: `09${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`,
                                password: who.password,
                            }),
                        });
                        const authS = await loginToken(who);
                        const call = async (token, method, path, body) => {
                            const res = await fetch(`${base}${path}`, {
                                method,
                                headers: token ? as(token) : JSON_HEADERS,
                                body: body === undefined ? undefined : JSON.stringify(body),
                            });
                            let data = null;
                            try {
                                data = await res.json();
                            } catch {
                                // no body
                            }
                            return {
                                status: res.status,
                                body: data,
                                message: data?.message ?? data?.error ?? null,
                            };
                        };
                        const addOf = (p, quantity) =>
                            call(authS.token, "POST", "/cart/add-to-cart", {
                                productId: p._id,
                                quantity,
                                subtotal: cents(quantity * p.price),
                            });
                        const setQty = (p, newQuantity) =>
                            call(authS.token, "PATCH", "/cart/update-cart-quantity", {
                                productId: p._id,
                                newQuantity,
                            });
                        const archive = (p, reason) =>
                            call(
                                adminAuth.token,
                                "PATCH",
                                `/products/${p._id}/archive`,
                                reason ? { reason } : undefined,
                            );
                        const activate = (p) =>
                            call(adminAuth.token, "PATCH", `/products/${p._id}/activate`);
                        const cartS = () => call(authS.token, "GET", "/cart/get-cart");
                        const orderCount = async () => {
                            const got = await call(authS.token, "GET", "/orders/my-orders");
                            return got.status === 200 ? got.body.orders.length : 0;
                        };
                        const lineOf = (res, p) =>
                            res.body?.cart?.cartItems?.find((i) => i.productId === p._id);
                        const sentSince = (from, method, url) =>
                            net.requests
                                .slice(from)
                                .filter((r) => r.method === method && r.url === url);
                        const statusSince = (from, url) =>
                            net.responses
                                .slice(from)
                                .filter((r) => r.type !== "Preflight" && r.url === url)
                                .map((r) => r.status);
                        const removeSel = (name) =>
                            `main button[aria-label=${q(`Remove ${name}`)}]`;
                        const clickRemove30 = (name) =>
                            page.run(`document.querySelector(${q(removeSel(name))}).click()`);
                        const cartView = () =>
                            page.run(`(() => {
                                const r = (el) => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), t: Math.round(b.top), b: Math.round(b.bottom) }; };
                                const rows = [...document.querySelectorAll(".cm-cart-row")].map((row) => {
                                    const tag = row.querySelector(".cm-tag");
                                    const plus = row.querySelector('.cm-qty-btn[aria-label^="Increase"]');
                                    const rm = row.querySelector(".cm-cart-remove");
                                    return {
                                        name: row.querySelector(".cm-cart-name").textContent.trim(),
                                        tag: tag ? tag.textContent.trim() : null,
                                        tagColor: tag ? getComputedStyle(tag).color : null,
                                        tagBg: tag ? getComputedStyle(tag).backgroundColor : null,
                                        tagBorder: tag ? getComputedStyle(tag).borderTopColor : null,
                                        qty: row.querySelector(".cm-qty-value")?.textContent.trim() ?? null,
                                        limit: row.querySelector(".cm-limit")?.textContent.trim() ?? null,
                                        each: row.querySelector(".cm-cart-each")?.textContent.trim() ?? null,
                                        plusOff: plus ? plus.disabled : null,
                                        plus: plus ? r(plus) : null,
                                        // ECA-30R2: tagged rows keep the quantity with both buttons disabled; a row that cannot load has no stepper.
                                        stepOff: [...row.querySelectorAll(".cm-qty-btn")].length === 2 && [...row.querySelectorAll(".cm-qty-btn")].every((b) => b.disabled),
                                        stepOn: [...row.querySelectorAll(".cm-qty-btn")].length === 2 && [...row.querySelectorAll(".cm-qty-btn")].every((b) => !b.disabled),
                                        noStepper: !row.querySelector(".cm-qty"),
                                        subtotal: row.querySelector(".cm-cart-subtotal")?.textContent.trim() ?? null,
                                        tin: !!row.querySelector(".cm-tin"),
                                        removeOff: rm.disabled,
                                        remove: r(rm),
                                    };
                                });
                                const btn = document.querySelector(".cm-cart-checkout");
                                const line = document.querySelector(".cm-cart-blocked");
                                return {
                                    rows,
                                    checkout: btn ? { off: btn.disabled, box: r(btn) } : null,
                                    line: line ? { text: line.textContent.trim(), role: line.getAttribute("role"), above: r(line).b <= r(btn).t, color: getComputedStyle(line).color } : null,
                                    summary: [...document.querySelectorAll(".cm-cart-summary-line span")].map((el) => el.textContent.trim()),
                                    alerts: [...document.querySelectorAll('main [role="alert"]')].map((el) => el.textContent.trim()),
                                    placed: !!document.querySelector(".cm-order-placed"),
                                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                                };
                            })()`);
                        const openCart = async (rows) => {
                            await open("/cart", ".cm-cart-row");
                            await page.until(
                                `document.querySelectorAll(".cm-cart-row").length === ${rows} && [...document.querySelectorAll(".cm-cart-name")].every((el) => el.textContent.trim())`,
                                `${rows} cart rows with names`,
                                10000,
                            );
                            await sleep(200);
                        };
                        const productView = () =>
                            page.run(`(() => {
                                const r = (el) => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; };
                                const plus = document.querySelector('.cm-add .cm-qty-btn[aria-label^="Increase"]');
                                const minus = document.querySelector('.cm-add .cm-qty-btn[aria-label^="Decrease"]');
                                const add = [...document.querySelectorAll(".cm-add button")].find((b) => b.textContent.trim().toLowerCase() === "add to cart");
                                const tag = document.querySelector(".cm-product-info .cm-tag");
                                return {
                                    qty: document.querySelector(".cm-qty-value")?.textContent.trim() ?? null,
                                    plusOff: plus ? plus.disabled : null,
                                    plus: plus ? r(plus) : null,
                                    minusOff: minus ? minus.disabled : null,
                                    addOff: add ? add.disabled : null,
                                    limit: document.querySelector(".cm-add .cm-limit")?.textContent.trim() ?? null,
                                    error: document.querySelector(".cm-add .cm-error")?.textContent.trim() ?? null,
                                    banner: !!document.querySelector(".cm-added"),
                                    tag: tag ? tag.textContent.trim() : null,
                                    hasAdd: !!document.querySelector(".cm-add"),
                                    buttons: document.querySelectorAll("main button").length,
                                    logIn: !!document.querySelector(".cm-guest-block"),
                                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                                };
                            })()`);
                        const badgeIs = (n) =>
                            page.until(
                                `document.querySelector(".cm-nav .cm-cart-count")?.textContent.trim() === ${q(String(n))}`,
                                `the badge to show ${n}`,
                                8000,
                            );
                        const MISSING = "6650a1b2c3d4e5f6071829ff";

                        // -- 1: what the server refuses (API) --
                        await activate(productD);
                        const missing = await call(authS.token, "POST", "/cart/add-to-cart", {
                            productId: MISSING,
                            quantity: 1,
                            subtotal: 1,
                        });
                        await archive(productD, "out_of_stock");
                        const archivedAdd = await addOf(productD, 1);
                        const sixAdd = await addOf(productB, 6);
                        const noCart = await cartS();
                        check(
                            "ECA-30 API: add-to-cart answers 400 `Product is not available` for a missing product and for an archived one, and 400 `Limited supply: max 5` for 6 of an active one; none created a cart (GET /cart/get-cart 404)",
                            registered.status === 201 &&
                                missing.status === 400 &&
                                missing.message === "Product is not available" &&
                                archivedAdd.status === 400 &&
                                archivedAdd.message === "Product is not available" &&
                                sixAdd.status === 400 &&
                                sixAdd.message === COPY.limit &&
                                noCart.status === 404,
                            JSON.stringify(
                                [missing, archivedAdd, sixAdd].map((x) => [x.status, x.message]),
                            ),
                        );
                        await activate(productD);
                        const addD = await addOf(productD, 1);
                        const addB2 = await addOf(productB, 2);
                        const over = await setQty(productB, 6);
                        const afterOver = await cartS();
                        check(
                            "ECA-30 API: B x2 and D x1 are added (201); update-cart-quantity to 6 answers 400 `Limited supply: max 5` and B stays at 2",
                            addD.status === 201 &&
                                addB2.status === 201 &&
                                over.status === 400 &&
                                over.message === COPY.limit &&
                                lineOf(afterOver, productB)?.quantity === 2,
                            JSON.stringify({
                                over: [over.status, over.message],
                                b: lineOf(afterOver, productB)?.quantity,
                            }),
                        );
                        await archive(productD, "out_of_stock");
                        const ordersBefore = await orderCount();
                        const refusedOrder = await call(authS.token, "POST", "/orders/checkout");
                        const afterRefused = await cartS();
                        check(
                            "ECA-30 API: checkout with an archived item answers 400 `Remove unavailable items to check out.`, creates no order (GET /orders/my-orders count unchanged) and keeps the cart",
                            refusedOrder.status === 400 &&
                                refusedOrder.message === COPY.blocked &&
                                (await orderCount()) === ordersBefore &&
                                afterRefused.body?.cart?.cartItems?.length === 2,
                            JSON.stringify({
                                status: refusedOrder.status,
                                message: refusedOrder.message,
                                orders: ordersBefore,
                            }),
                        );

                        // -- 2: AC1, an archived product in the cart: the tag and the held CHECK OUT --
                        await page.run(`localStorage.setItem("token", ${q(authS.token)})`);
                        for (const [reason, label] of [
                            ["out_of_stock", COPY.outOfStock],
                            ["discontinued", COPY.discontinued],
                            [null, COPY.notForSale],
                        ]) {
                            await archive(productD, reason);
                            const served = await (
                                await fetch(`${base}/products/${productD._id}`)
                            ).json();
                            await openCart(2);
                            const v = await cartView();
                            const rowD = v.rows.find((row) => row.name === productD.name);
                            const rowB = v.rows.find((row) => row.name === productB.name);
                            note(rowD?.tag, v.line?.text);
                            check(
                                `ECA-30 AC1: GET /products/:id says isActive false, unavailableReason ${reason}; the cart row shows the tag \`${label}\`, the active row has none, CHECK OUT is disabled and \`${COPY.blocked}\` sits above it`,
                                served.isActive === false &&
                                    served.unavailableReason === reason &&
                                    rowD?.tag === label &&
                                    rowB?.tag === null &&
                                    v.checkout?.off === true &&
                                    v.line?.text === COPY.blocked &&
                                    v.line.role === "status" &&
                                    v.line.above &&
                                    // ECA-30R2: status text is the Text token; the tagged row's stepper is disabled, the quantity kept; known prices keep real numbers.
                                    v.line.color === rgb(TOKENS[theme].text) &&
                                    rowD?.stepOff === true &&
                                    rowD.qty === "1" &&
                                    rowB?.stepOn === true &&
                                    v.summary[1] !== DASH &&
                                    v.summary[3].startsWith("$"),
                                JSON.stringify({
                                    served: [served.isActive, served.unavailableReason],
                                    tag: rowD?.tag,
                                    checkout: v.checkout,
                                    line: v.line,
                                }),
                            );
                            if (reason === "out_of_stock") {
                                check(
                                    "ECA-30 layout: the tag is the Text token on the Surface token, 44px+ hit areas on CHECK OUT, REMOVE and the stepper, no sideways scroll",
                                    rowD.tagColor === rgb(TOKENS[theme].text) &&
                                        rowD.tagBg === rgb(TOKENS[theme].surface) &&
                                        rowD.tagBorder === rgb(TOKENS[theme].text) &&
                                        v.checkout.box.h >= 44 &&
                                        v.rows.every(
                                            (row) =>
                                                row.remove.h >= 44 &&
                                                row.remove.w >= 44 &&
                                                row.plus.h >= 44 &&
                                                row.plus.w >= 44,
                                        ) &&
                                        v.overflow <= 0,
                                    JSON.stringify({
                                        color: rowD.tagColor,
                                        bg: rowD.tagBg,
                                        border: rowD.tagBorder,
                                        overflow: v.overflow,
                                    }),
                                );
                                screenshots.push(
                                    await shot(`cart-unavailable-tags-${theme}-${width}`, {
                                        full: true,
                                    }),
                                );
                            }
                        }
                        const markRm = net.requests.length;
                        await clickRemove30(productD.name);
                        await page.until(
                            `document.querySelectorAll(".cm-cart-row").length === 1 && !document.querySelector(".cm-cart-blocked")`,
                            "the archived row to go",
                            10000,
                        );
                        const afterRm = await cartView();
                        check(
                            "ECA-30 AC1: REMOVE works on the archived row (one PATCH remove-from-cart), the row goes and CHECK OUT is enabled again",
                            sentSince(
                                markRm,
                                "PATCH",
                                `${base}/cart/${productD._id}/remove-from-cart`,
                            ).length === 1 &&
                                afterRm.rows.length === 1 &&
                                afterRm.checkout?.off === false &&
                                afterRm.line === null,
                            JSON.stringify({
                                rows: afterRm.rows.length,
                                checkout: afterRm.checkout,
                            }),
                        );

                        // -- 3: AC2, a product whose request fails --
                        const addC30 = await addOf(productC, 1);
                        const failS = await pausePatches(
                            state,
                            `${base}/products/${productC._id}`,
                            "GET",
                        );
                        failS.fail();
                        try {
                            const markC = net.requests.length;
                            await openCart(2);
                            const v = await cartView();
                            const rowC = v.rows.find((row) => row.name === COPY.loadFailed);
                            note(rowC?.name, v.line?.text);
                            check(
                                `ECA-30 AC2: with GET /products/<C> failed in the browser the row reads \`${COPY.loadFailed}\` (no price line, no tag, one request), CHECK OUT is disabled with the line above it`,
                                addC30.status === 201 &&
                                    !!rowC &&
                                    rowC.each === null &&
                                    rowC.tag === null &&
                                    sentSince(markC, "GET", `${base}/products/${productC._id}`)
                                        .length === 1 &&
                                    v.checkout?.off === true &&
                                    v.line?.text === COPY.blocked &&
                                    // ECA-30R2: placeholder only, and Items / TOTAL are dashes (no $).
                                    rowC.noStepper === true &&
                                    rowC.subtotal === null &&
                                    rowC.tin === false &&
                                    v.line.color === rgb(TOKENS[theme].text) &&
                                    JSON.stringify(v.summary) ===
                                        JSON.stringify(["Items", DASH, "Total", DASH]),
                                JSON.stringify({
                                    rows: v.rows.map((row) => row.name),
                                    checkout: v.checkout,
                                    summary: v.summary,
                                }),
                            );
                            screenshots.push(
                                await shot(`cart-load-failed-${theme}-${width}`, { full: true }),
                            );
                            await clickRemove30(COPY.loadFailed);
                            await page.until(
                                `document.querySelectorAll(".cm-cart-row").length === 1 && !document.querySelector(".cm-cart-blocked")`,
                                "the row that could not load to go",
                                10000,
                            );
                            const afterC = await cartView();
                            check(
                                "ECA-30 AC2: REMOVE works on that row and CHECK OUT is enabled again",
                                afterC.rows.length === 1 &&
                                    afterC.checkout?.off === false &&
                                    afterC.line === null,
                                JSON.stringify(afterC.checkout),
                            );
                        } finally {
                            failS.close();
                        }

                        // -- 4: AC3/AC4, the cap of 5 --
                        await open(`/products/${productB._id}`, ".cm-add");
                        await badgeIs(2);
                        const p0 = await productView();
                        await page.run(
                            `document.querySelector('main button[aria-label="Increase quantity"]').click()`,
                        );
                        await page.run(
                            `document.querySelector('main button[aria-label="Increase quantity"]').click()`,
                        );
                        await page.until(
                            `document.querySelector(".cm-qty-value")?.textContent.trim() === "3"`,
                            "the stepper to show 3",
                            4000,
                        );
                        const markCap = net.requests.length;
                        await page.run(
                            `document.querySelector('main button[aria-label="Increase quantity"]').click()`,
                        );
                        await sleep(300);
                        const p3 = await productView();
                        note(p3.limit);
                        check(
                            "ECA-30 AC4: with 2 in the cart the product page stepper allows 3 more (shows 3), then + is disabled and `Limited supply: max 5` shows; a further click changes nothing and sends nothing",
                            p0.qty === "1" &&
                                p0.plusOff === false &&
                                p0.limit === null &&
                                p3.qty === "3" &&
                                p3.plusOff === true &&
                                p3.limit === COPY.limit &&
                                p3.plus.h >= 44 &&
                                net.requests.slice(markCap).filter((r) => r.type !== "Preflight")
                                    .length === 0,
                            JSON.stringify({ p0, p3 }),
                        );
                        const to5 = await setQty(productB, 5);
                        await open(`/products/${productB._id}`, ".cm-add");
                        await badgeIs(5);
                        const markNone = net.requests.length;
                        await page.run(
                            `[...document.querySelectorAll(".cm-add button")].find((b) => b.textContent.trim().toLowerCase() === "add to cart").click()`,
                        );
                        await sleep(300);
                        const p5 = await productView();
                        note(p5.limit);
                        check(
                            "ECA-30 AC3/AC4 + ECA-30R2: with 5 in the cart the stepper shows 0, + , - and ADD TO CART are disabled, `Limited supply: max 5` shows and a click sends no POST",
                            to5.status === 200 &&
                                p5.qty === "0" &&
                                p5.plusOff === true &&
                                p5.minusOff === true &&
                                p5.addOff === true &&
                                p5.limit === COPY.limit &&
                                p5.banner === false &&
                                p5.overflow <= 0 &&
                                sentSince(markNone, "POST", `${base}/cart/add-to-cart`).length ===
                                    0,
                            JSON.stringify(p5),
                        );
                        screenshots.push(
                            await shot(`product-cap-${theme}-${width}`, { full: true }),
                        );
                        await openCart(1);
                        const markRow = net.requests.length;
                        await page.run(
                            `document.querySelector('.cm-cart-row .cm-qty-btn[aria-label^="Increase"]').click()`,
                        );
                        await sleep(300);
                        const c5 = await cartView();
                        note(c5.rows[0]?.limit);
                        check(
                            "ECA-30 AC3/AC4: the cart row at 5 has + disabled and `Limited supply: max 5` under the stepper; a click sends no PATCH and the quantity stays 5",
                            c5.rows[0].qty === "5" &&
                                c5.rows[0].plusOff === true &&
                                c5.rows[0].limit === COPY.limit &&
                                c5.overflow <= 0 &&
                                sentSince(markRow, "PATCH", `${base}/cart/update-cart-quantity`)
                                    .length === 0,
                            JSON.stringify(c5.rows[0]),
                        );
                        screenshots.push(await shot(`cart-cap-${theme}-${width}`, { full: true }));

                        // -- 5: AC5, the page of an archived product --
                        await archive(productD, "discontinued");
                        await open(`/products/${productD._id}`, ".cm-product-title");
                        const shopperView = await productView();
                        screenshots.push(
                            await shot(`product-unavailable-${theme}-${width}`, { full: true }),
                        );
                        await page.run(`localStorage.removeItem("token")`);
                        await open(`/products/${productD._id}`, ".cm-product-title");
                        const guestView = await productView();
                        note(shopperView.tag, guestView.tag);
                        check(
                            "ECA-30 AC5: an archived product's page shows its tag (`Discontinued`) instead of ADD TO CART for a shopper, and instead of the Log in block for a guest",
                            shopperView.tag === COPY.discontinued &&
                                shopperView.hasAdd === false &&
                                shopperView.buttons === 0 &&
                                guestView.tag === COPY.discontinued &&
                                guestView.hasAdd === false &&
                                guestView.logIn === false,
                            JSON.stringify({ shopperView, guestView }),
                        );

                        // -- 6: AC6, the server changes behind an open page --
                        await page.run(`localStorage.setItem("token", ${q(authS.token)})`);
                        await setQty(productB, 1);
                        await open(`/products/${productB._id}`, ".cm-add");
                        await badgeIs(1);
                        await page.run(
                            `document.querySelector('main button[aria-label="Increase quantity"]').click()`,
                        );
                        await page.until(
                            `document.querySelector(".cm-qty-value")?.textContent.trim() === "2"`,
                            "the stepper to show 2",
                            4000,
                        );
                        await setQty(productB, 4);
                        const markAdd = net.requests.length;
                        const markAddR = net.responses.length;
                        await page.run(
                            `[...document.querySelectorAll(".cm-add button")].find((b) => b.textContent.trim().toLowerCase() === "add to cart").click()`,
                        );
                        await page.until(
                            `!!document.querySelector(".cm-add .cm-error")`,
                            "the server message under the stepper",
                            8000,
                        );
                        const refusedAdd = await productView();
                        const afterAdd = await cartS();
                        note(refusedAdd.error);
                        check(
                            "ECA-30 AC6: with the cart changed behind the page (B now 4) ADD TO CART x2 shows the server text, no banner, keeps the stepper at 2 and the cart at 4; one POST, answered 400",
                            refusedAdd.error === COPY.limit &&
                                refusedAdd.banner === false &&
                                refusedAdd.qty === "2" &&
                                lineOf(afterAdd, productB)?.quantity === 4 &&
                                sentSince(markAdd, "POST", `${base}/cart/add-to-cart`).length ===
                                    1 &&
                                statusSince(markAddR, `${base}/cart/add-to-cart`).join() === "400",
                            JSON.stringify({
                                error: refusedAdd.error,
                                qty: refusedAdd.qty,
                                b: lineOf(afterAdd, productB)?.quantity,
                            }),
                        );
                        await setQty(productB, 2);
                        await activate(productD);
                        await addOf(productD, 1);
                        await openCart(2);
                        const before6 = await cartView();
                        await archive(productD, "discontinued");
                        const ordersBefore6 = await orderCount();
                        const markCo = net.requests.length;
                        const markCoR = net.responses.length;
                        await page.run(`document.querySelector(".cm-cart-checkout").click()`);
                        await page.until(
                            `!!document.querySelector('main [role="alert"]') && !!document.querySelector(".cm-cart-row .cm-tag")`,
                            "the server message and the tag after the refused checkout",
                            10000,
                        );
                        await sleep(300);
                        const after6 = await cartView();
                        const afterCo = await cartS();
                        note(
                            ...after6.alerts,
                            after6.line?.text,
                            after6.rows.find((row) => row.tag)?.tag,
                        );
                        check(
                            "ECA-30 AC6: the product was archived behind the open cart; CHECK OUT shows the server text, keeps both rows, no ORDER PLACED, no order is created; one POST answered 400; the page then asks again and tags the row, CHECK OUT stays held",
                            before6.checkout?.off === false &&
                                before6.rows.every((row) => row.tag === null) &&
                                after6.alerts.includes(COPY.blocked) &&
                                after6.rows.length === 2 &&
                                after6.placed === false &&
                                (await orderCount()) === ordersBefore6 &&
                                afterCo.body?.cart?.cartItems?.length === 2 &&
                                sentSince(markCo, "POST", `${base}/orders/checkout`).length === 1 &&
                                statusSince(markCoR, `${base}/orders/checkout`).join() === "400" &&
                                after6.rows.some((row) => row.tag === COPY.discontinued) &&
                                after6.checkout?.off === true &&
                                after6.line?.text === COPY.blocked,
                            JSON.stringify({
                                alerts: after6.alerts,
                                rows: after6.rows.map((row) => [row.name, row.tag]),
                                checkout: after6.checkout,
                            }),
                        );

                        // -- 7: AC7, the copy --
                        check(
                            "ECA-30 AC7: each of the six new strings was read from the screen and is in DESIGN.md Copy, spelled the same",
                            Object.values(COPY).every(
                                (s) => seen.has(s) && designCopy.includes(`"${s}"`),
                            ),
                            JSON.stringify(
                                Object.values(COPY).map((s) => [
                                    s,
                                    seen.has(s),
                                    designCopy.includes(`"${s}"`),
                                ]),
                            ),
                        );
                    }

                    check(
                        "no console errors",
                        page.consoleErrors.length === errorsBefore,
                        page.consoleErrors.slice(errorsBefore, errorsBefore + 3).join(" | ") ||
                            "none",
                    );
                    await page.run(`localStorage.removeItem("token")`);
                }

                return { width, ok: checks.every((x) => x.ok), checks, screenshots };
            } finally {
                // Cleanup: the test product leaves the shop (archived). Test users and carts stay in the private DB.
                if (product?._id) await adminCall("PATCH", `/products/${product._id}/archive`);
                if (productB?._id) await adminCall("PATCH", `/products/${productB._id}/archive`);
                if (productC?._id) await adminCall("PATCH", `/products/${productC._id}/archive`);
                if (productD?._id) await adminCall("PATCH", `/products/${productD._id}/archive`);
                failC?.close();
                pauser?.close();
                net.close();
                await page.run(`localStorage.clear()`).catch(() => {});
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
