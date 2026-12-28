# Lekhapal Sewa

**Standalone repository for Lekhapal Sewa accounting and billing software.**

- Application: React + Vite
- Backend: Supabase project (separate tenant workspaces within the app)
- Language: Nepali and English
- Calendar: Bikram Sambat (BS) and Gregorian (AD)
- Hosting: GitHub Pages

## Run locally

1. Install Node.js 22 or later.
2. Copy `.env.example` to `.env.local`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Run `npm install`.
5. Run `npm run dev`.

## Build

```sh
npm install
npm run build
npm run preview
```

## Deployment

Every push to `main` runs the GitHub Pages workflow. The Vite base path is `/Lekhapal-Sewa/`.

## Security

Only the Supabase publishable/anon key belongs in frontend configuration. Never add a service-role key, database password, or private credential to this repository.

## Scope

This repository contains only the Lekhapal Sewa application. The Alternative Business Consultancy company website remains in the separate `hamro-lekhapal` repository.


## Repository separation
The accounting application is maintained independently from the company website repository.
