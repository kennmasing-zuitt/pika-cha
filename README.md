# Pika Cha

Vue 3 client for the Pika Cha matcha shop. It talks to `pika-cha-server`.

## Local setup

Server (`kennmasing-zuitt/pika-cha-server`, branch `master`):

1. Clone it and run `npm install`.
2. Copy `.env.sample` to `.env` and set `MONGODB_STRING`, `JWT_SECRET_KEY` and `PORT=4000`.
3. Run `npm run seed`. It adds the admin (`admin@mail.com`) and the shopper (`jamesdoe@mail.com`).
   It adds no products.
4. Run `npm start`. The terminal shows `API is now online on port 4000`.

Client (this repo):

1. Run `npm install`.
2. Copy `.env.example` to `.env`. It sets `VITE_API_URL=http://localhost:4000`.
3. Run `npm run dev` and open <http://localhost:5173>. Use `localhost`, not `127.0.0.1`:
   the server only allows the origins `http://localhost:5173` and `http://localhost:8000`.

The home page lists the names from `GET /products/active`. Never commit a `.env` file.

## GitHub Pages

The Pages workflow builds pull requests without deploying. Pushes to `main` (or a
manual run on `main`) build and deploy `dist/` to <https://pikacha.masings.com>.
Keep Settings → Pages → Source set to **GitHub Actions**, with that custom domain
and **Enforce HTTPS** enabled. The custom domain serves the app at `/`, so no
repository subpath is needed.

Set the public Actions repository variable `VITE_API_URL` to the deployed HTTPS
API base URL before expecting catalog/auth calls to work. Vite embeds it at build
time; changing the variable requires another deployment. Never put secrets in a
`VITE_*` variable. Without it, the shell can render but API calls go to the Pages
origin and fail. The API must also allow `https://pikacha.masings.com` in CORS;
this workflow does not deploy or change the frozen backend.

The workflow copies `index.html` to `404.html` for direct Vue route visits. Those
visits render the app but retain GitHub Pages' HTTP 404 status. Builds are fresh
from source; the currently committed `dist/` is not used or updated by the workflow.

## Tests and verify

- `npm test` runs the Vitest suite once (fixtures in `src/mocks/`).
- `npm run lint`, `npm run format:check`, `npm run build`: the same checks CI runs.
- `npm run verify -- help` lists the verify CLI. `up` starts a private MongoDB, the server
  (read-only checkout next to this repo, or `PIKA_CHA_SERVER`), seeds it, builds the client against
  it and serves it on <http://localhost:5173>. Stop your dev server first. `down` stops it all.
  See `.agents/skills/verify-pc/SKILL.md`.
