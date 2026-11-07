# Church ERP

Church ERP is a multi-tenant church administration platform being built from
the product and technical specifications in [`Context/`](./Context/).

## Current development slice

The public landing page and sign-in preview are presentation-only. The API and
PostgreSQL/Prisma tenant foundation are being built, but authentication,
organization assignments, member data, and protected workflows are not
implemented yet.

Do not treat the current tenant-scoped database helpers as complete tenant
authorization. Protected routes and data-bearing dashboards remain gated until
authentication, authorization, and tenant-isolation integration tests are
implemented and passing.

## Requirements

- Node.js and npm
- PostgreSQL 15 or newer

## Run the web app

```powershell
npm install
npm run dev:web
```

Open `http://localhost:3000`.

## Configure the API and database

1. Create a dedicated PostgreSQL database named `church_erp`.
2. Using a database administrator, provision the migration and runtime roles
   with `prisma/roles.sql`. Set both role passwords interactively with
   PostgreSQL's `\password` command or through your secret manager; do not put
   real credentials in source control.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` to the restricted
   `church_erp_runtime` login. Set `DIRECT_DATABASE_URL` to the separate
   `church_erp_migrator` login only when configuring Prisma's migration
   connection in deployment tooling.
4. Apply migrations with `npm run db:migrate:deploy`.
5. Start the API with `npm run dev:api`. The health endpoint is
   `http://localhost:4000/api/v1/health`.

The runtime login must remain a non-owner, non-superuser role without
`BYPASSRLS`. The migration connection is separate from the runtime connection.
Production deployments should use `db:migrate:deploy`, never `migrate dev`.
Restrict `CORS_ORIGINS` to the exact web origins that need browser access.

## Validate

```powershell
npm run lint:web
npm run typecheck:web
npm run build:web
npm run prisma:validate
npm run lint:api
npm run typecheck:api
npm run build:api
```

The project is not production-ready until authentication, authorization,
tenant-isolation integration tests, CI, backup/restore validation, and
operational controls are complete.
