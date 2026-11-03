# Church ERP

Church ERP is a multi-tenant church administration platform being built from
the product and technical specifications in [`Context/`](./Context/).

## Current development slice

The first increment is the presentation-only public landing page and sign-in
visuals in `apps/web`. Authentication and API integration are not implemented
yet. The sign-in screen clearly indicates this and does not accept or store
credentials.

Dashboards and membership screens remain gated until tenant isolation and
authorization are implemented and tested, as required by the implementation
backlog.

## Requirements

- Node.js and npm

## Run the web app

```powershell
npm install
npm run dev:web
```

Open `http://localhost:3000`.

## Validate

```powershell
npm run lint:web
npm run typecheck:web
npm run build:web
```
