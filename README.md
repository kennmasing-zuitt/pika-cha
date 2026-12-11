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

## Container migration (prepared, not cut over)

The client will move to the existing droplet at `pikacha.masings.com`; Pages stays
active until that separate cutover. Do not change the Pages `VITE_API_URL` variable
to `/api`: Pages cannot proxy it. No DNS, infrastructure or backend change is made
by this packaging.

```sh
docker build --build-arg VITE_API_URL=/api -t pika-cha:local .
python3 scripts/container-smoke.py pika-cha:local
docker run --rm -p 8080:8080 pika-cha:local
```

The image builds fresh with Node 22 and serves the SPA as non-root nginx on 8080.
`VITE_API_URL=/api` is baked in at build time (not a runtime env setting). The
container deliberately returns 404 for `/api`; the droplet edge proxy must route
`/api/` to the server **stripping `/api/`**, e.g. `/api/users/login` → `/users/login`,
and route everything else to this client on 8080. Preserve SPA deep links; missing
hashed assets must remain 404.

Release Please opens a semver release PR from conventional commits on `main`,
starting at **1.0.0** (`feat` minor, `fix` patch, breaking changes major). Squash
with a conventional title. Enable Actions' “Allow GitHub Actions to create and
approve pull requests” setting. Review/merge the release PR separately: its merge
creates `vX.Y.Z` and a GitHub release, then the **same workflow** publishes only
`ghcr.io/kennmasing-zuitt/pika-cha:X.Y.Z` (linux/amd64). Ordinary main pushes and
PRs never publish images. Token-created release PRs may need a user-originated
update or an approved App/PAT setup if required checks do not start automatically.

Manual Release Please dispatch accepts `X.Y.Z` only for an existing non-draft,
non-prerelease GitHub release and builds its tag, not current main. It recovers a
missing image; an existing image tag is never overwritten. Registry-check failures
other than explicit absence abort publishing. PR Container CI builds and smokes
the actual image without registry credentials.

Before cutover: publish both release images, verify their exact semver tags and
pin those verified tags in the separately reviewed infra change. Do not assume
matching versions: the client starts at 1.0.0, while the server's existing 1.0.0
baseline normally produces a first new patch release of 1.0.1. Verify HTTPS,
`/api` routing, auth/catalog and deep links against the
droplet before changing DNS. Keep Pages available for rollback. Only after the
new origin is verified, remove the Pages custom domain and disable its workflow
in GitHub; do not disable it as part of this packaging change.

## Tests and verify

- `npm test` runs the Vitest suite once (fixtures in `src/mocks/`).
- `npm run lint`, `npm run format:check`, `npm run build`: the same checks CI runs.
- `npm run verify -- help` lists the verify CLI. `up` starts a private MongoDB, the server
  (read-only checkout next to this repo, or `PIKA_CHA_SERVER`), seeds it, builds the client against
  it and serves it on <http://localhost:5173>. Stop your dev server first. `down` stops it all.
  See `.agents/skills/verify-pc/SKILL.md`.
