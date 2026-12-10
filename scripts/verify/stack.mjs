// verify stack supervisor: runs the whole local stack as ONE process group so `up` and `down`
// have a single thing to start and stop.
//   mongod (private data dir) -> seed -> pika-cha-server API -> fixture products -> vite preview
// Usage (started by project.mjs): node stack.mjs <mongoPort> <apiPort> <serverDir> <mongodBin> <outDir>
// Progress and errors go to .verify/stack.json ({ready:true} or {error}). Secrets stay in memory.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dir = join(root, ".verify");
const [mongoPort, apiPort, serverDir, mongodBin, outDir] = process.argv.slice(2);
const CLIENT_PORT = 5173;
const stackFile = join(dir, "stack.json");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const children = [];
let stopping = false;
const info = { ready: false, mongoPort: Number(mongoPort), apiPort: Number(apiPort) };
const save = (extra = {}) => {
    Object.assign(info, extra);
    writeFileSync(stackFile, JSON.stringify(info, null, 2) + "\n");
};

function stopAll() {
    stopping = true;
    for (const child of children) {
        try {
            child.kill("SIGTERM");
        } catch {
            // already gone
        }
    }
}

function fail(message) {
    if (stopping) return;
    save({ ready: false, error: message });
    stopAll();
    setTimeout(() => process.exit(1), 300);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
        stopAll();
        setTimeout(() => process.exit(0), 300);
    });
}

function run(name, cmd, args, { cwd, env = {}, watch = true } = {}) {
    const log = join(dir, "logs", `${name}.log`);
    const fd = openSync(log, "w");
    const child = spawn(cmd, args, {
        cwd,
        stdio: ["ignore", fd, fd],
        env: { ...process.env, ...env },
    });
    closeSync(fd);
    child.logFile = log;
    children.push(child);
    child.on("error", (err) => fail(`${name} could not start: ${err.message}`));
    if (watch) {
        child.on("exit", (code, signal) => {
            if (!stopping) fail(`${name} exited (${signal ?? code}). See .verify/logs/${name}.log`);
        });
    }
    return child;
}

const logText = (child) => {
    try {
        return readFileSync(child.logFile, "utf8");
    } catch {
        return "";
    }
};

async function waitPort(port, label, hosts = ["127.0.0.1"]) {
    for (let i = 0; i < 150; i++) {
        for (const host of hosts) {
            const open = await new Promise((done) => {
                const socket = connect({ port, host });
                socket.once("connect", () => (socket.destroy(), done(true)));
                socket.once("error", () => done(false));
            });
            if (open) return;
        }
        await sleep(200);
    }
    throw new Error(`${label} did not open port ${port}`);
}

async function waitLog(child, text, label) {
    for (let i = 0; i < 150; i++) {
        if (logText(child).includes(text)) return;
        await sleep(200);
    }
    throw new Error(`${label} never logged "${text}"`);
}

async function main() {
    mkdirSync(join(dir, "logs"), { recursive: true });
    save({ phase: "mongod" });

    const dbPath = join(dir, "mongo");
    rmSync(dbPath, { recursive: true, force: true });
    mkdirSync(dbPath, { recursive: true });
    run("mongod", mongodBin, ["--dbpath", dbPath, "--port", mongoPort, "--bind_ip", "127.0.0.1"]);
    await waitPort(Number(mongoPort), "mongod");

    const serverEnv = {
        MONGODB_STRING: `mongodb://127.0.0.1:${mongoPort}/pikacha`,
        PORT: apiPort,
        JWT_SECRET_KEY: randomBytes(24).toString("hex"),
    };

    save({ phase: "seed" });
    const seed = run("seed", "npm", ["run", "seed"], {
        cwd: serverDir,
        env: serverEnv,
        watch: false,
    });
    const seedCode = await new Promise((done) => seed.on("exit", done));
    if (seedCode !== 0) throw new Error("npm run seed failed. See .verify/logs/seed.log");

    save({ phase: "api" });
    const api = run("api", "npm", ["start"], { cwd: serverDir, env: serverEnv });
    await waitLog(api, "API is now online", "the API");
    const apiBase = `http://localhost:${apiPort}`;
    for (let i = 0; i < 150; i++) {
        try {
            if ((await fetch(`${apiBase}/products/active`)).status === 200) break;
        } catch {
            // not up yet
        }
        if (i === 149) throw new Error("GET /products/active never answered 200");
        await sleep(200);
    }

    // The server's seed adds users only: add two products so the home page has something to list.
    // The admin login comes from the server's seed.js (read here, never printed).
    save({ phase: "products" });
    const seedSource = readFileSync(join(serverDir, "seed.js"), "utf8");
    const adminPassword = /email: 'admin@mail\.com',\s*password: '([^']+)'/.exec(seedSource)?.[1];
    if (!adminPassword) throw new Error("admin login not found in the server's seed.js");
    const login = await fetch(`${apiBase}/users/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "admin@mail.com", password: adminPassword }),
    });
    if (login.status !== 200) throw new Error(`admin login answered ${login.status}`);
    const { access } = await login.json();
    for (const product of [
        { name: "Ceremonial Uji 30g", description: "Stone-ground first harvest.", price: 1800 },
        { name: "Premium Kyoto 100g", description: "Everyday whisking grade.", price: 1200 },
    ]) {
        const res = await fetch(`${apiBase}/products`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}` },
            body: JSON.stringify(product),
        });
        if (res.status !== 201) throw new Error(`POST /products answered ${res.status}`);
    }

    save({ phase: "client" });
    run(
        "preview",
        join(root, "node_modules", ".bin", "vite"),
        [
            "preview",
            "--host",
            "localhost",
            "--port",
            String(CLIENT_PORT),
            "--strictPort",
            "--outDir",
            outDir,
        ],
        { cwd: root },
    );
    await waitPort(CLIENT_PORT, "the client", ["127.0.0.1", "::1"]);

    const seeded = [...logText(seed).matchAll(/Seeded (\S+)/g)].map((m) => m[1]);
    save({
        ready: true,
        phase: "ready",
        clientPort: CLIENT_PORT,
        seeded,
        onlineLine: (/API is now online on port \d+/.exec(logText(api)) ?? [""])[0],
    });
}

main().catch((err) => fail(err.message));
// Keep the process alive while the children run.
setInterval(() => {}, 1 << 30);
