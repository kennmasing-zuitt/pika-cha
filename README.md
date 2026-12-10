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

## Tests and verify

- `npm test` runs the Vitest suite once (fixtures in `src/mocks/`).
- `npm run lint`, `npm run format:check`, `npm run build`: the same checks CI runs.
- `npm run verify -- help` lists the verify CLI. `up` starts a private MongoDB, the server
  (read-only checkout next to this repo, or `PIKA_CHA_SERVER`), seeds it, builds the client against
  it and serves it on <http://localhost:5173>. Stop your dev server first. `down` stops it all.
  See `.agents/skills/verify-pc/SKILL.md`.
