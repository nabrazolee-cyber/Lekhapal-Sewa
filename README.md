# Lekhapal Sewa

General-purpose accounting software for different types of businesses in Nepal.

## Repository separation
The existing repository root is the public website for Alternative Business Consultancy Pvt. Ltd. It remains unchanged. This application is developed under `/erp` on the `erp-foundation` branch; the product itself is named Lekhapal Sewa, not ERP.

## Web preview
The browser preview is published at the Lekhapal Sewa subpath when the Pages deployment workflow succeeds. The existing company website root is preserved.

## Current implementation status
- React + Vite application shell.
- Supabase Auth sign-in integration.
- Multi-business workspace: create and select separate business records.
- Initial PostgreSQL schema for businesses, business members, fiscal years, accounts, contacts, items, vouchers and voucher lines.
- Row Level Security policies scoped to business membership.
- Initial posted-voucher balancing constraint trigger.
- Remaining accounting screens are not yet implemented; do not use for live bookkeeping yet.

## Setup
1. Install Node.js LTS.
2. Copy `.env.example` to `.env.local`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Run `npm install` and `npm run dev`.

Never put a Supabase secret/service-role key in browser or desktop frontend code.

## Planned implementation
1. Fiscal year setup and chart of accounts.
2. Balanced voucher entry, posting, ledger and trial balance.
3. Sales, purchase, returns and customer/supplier balances.
4. Inventory, cash/bank and stock valuation.
5. Nepal VAT registers and tax reports.
6. Profit & Loss, Balance Sheet and exports.
7. Offline-first local data and reliable synchronization.
8. Windows desktop packaging, automated tests and security review.

The interface should remain simple for small and large businesses. Modules can be enabled according to each business's needs. Tax rates and rules must be configurable and reviewed against current Nepal law.
