# AutoDM

AutoDM replies to Instagram comments and sends a personal private message within seconds. AI writes the messages from the business's own knowledge, and the platform runs as a multi-tenant SaaS for creators and small businesses.

Product and technical design: [docs/superpowers/specs/2026-11-28-autodm-design.md](docs/superpowers/specs/2026-11-28-autodm-design.md).

## Repository map

| Path | What it is |
|---|---|
| `apps/web` | Vite + React single-page app. Marketing pages are prerendered to static HTML. Deployed as plain files to Hostinger. |
| `apps/api` | Hono API. Runs as a local Node server in development, and as AWS Lambda handlers (HTTP + SQS worker) when deployed. |
| `packages/core` | Server-only domain code: env validation, logging, errors, MongoDB access with enforced tenant scoping, job queue. |
| `packages/shared` | Browser-safe Zod contracts shared by web and API. |
| `infra` | AWS CDK app: SQS + DLQ, API and worker Lambdas, CloudFront in front of the API. |
| `tests/e2e` | Playwright browser tests. |
| `docs` | Architecture, data model, environment, capability matrix, deployment and Meta setup guides. |

## Prerequisites

- Node.js 22 or newer and npm.
- Nothing else for local development: no Docker, no MongoDB install, no AWS account, no social media credentials.

## Quickstart

```bash
npm install
cp .env.example .env.local
npm run dev:mongo   # terminal 1: local MongoDB on port 27018, data in .data/mongo
npm run dev:api     # terminal 2: API on http://localhost:8787
npm run dev:web     # terminal 3: website on http://localhost:5180
```

### Try the app locally

1. Open http://localhost:5180 and click **Create account**.
2. Confirm your email from the **test inbox** at http://localhost:5180/dev/mailbox. Locally, emails never leave your computer.
3. Name your workspace, then connect the **Test Instagram (practice account)**.
4. Explore the dashboard: Overview, Connected accounts and Settings (workspace, security and activity).

Useful pages in development:

- `http://localhost:5180/dev/design`: design system style guide (dev builds only).
- `http://localhost:5180/spike`: deploy checks. Run with `VITE_ENABLE_SPIKE=true VITE_API_URL=http://localhost:8787 npm run dev:web`.

## Checks

```bash
npm run lint
npm run typecheck
npm test                                   # unit + integration (in-memory MongoDB)
VITE_API_URL=http://localhost:8787 npm run build
npm run e2e                                # builds the site and runs Playwright
npm run db:indexes -w @autodm/core         # create MongoDB indexes for the configured database
```

## Documentation

- [Architecture](docs/architecture.md)
- [Data model and tenant isolation](docs/data-model.md)
- [Environment variables](docs/env.md)
- [API](docs/api.md)
- [Social platform capability matrix](docs/capability-matrix.md)
- [Deployment: Hostinger + AWS, and the deploy spike](docs/deployment.md)
- [Owner setup checklist: Meta, AWS, domain and accounts](docs/meta-app-setup.md)
