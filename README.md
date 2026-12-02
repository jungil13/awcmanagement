# ABEJO WATER CORP. (AWC) Management System

Operational Water Billing and Collection Management System built with **Vue 3**, **TypeScript**, **Vite**, **Tailwind CSS**, **Pinia**, **Vue Router**, and **Supabase (PostgreSQL)**.

---

## Features

- **Dashboard**: Live KPI cards, Chart.js graphs (Monthly Collections, Collections by Zone, Monthly Billing Summary, Paid vs Unpaid, Customer Distribution), and Operational Summaries with date & billing-period filters.
- **Zones Management**: Full CRUD for service areas, area codes, configurable per-m³ rates, customer counts, and deletion protection when customers are assigned.
- **Customers & Customer Profile**: Searchable, filterable, paginated customer registry with duplicate account/meter validation, auto-generated account numbers, and dedicated 4-tab profile (**Overview**, **Meter Readings**, **Bills / Billing Records**, **Payments**).
- **Meter Readings & Validation**: Automatic previous verified reading lookup, live consumption calculation, duplicate & negative-reading guards, anomaly flagging, and historical revision preservation (`correct_meter_reading`).
- **Billing, Additional Fees & Statement of Account (PDF)**: Transactional invoice generation (`generate_invoice_for_customer`), pre-finalization additional fees CRUD, and A4 print/download Statement of Account PDFs (`jsPDF`) resembling AWC's official SOA layout.
- **Payments & Receipts**: Partial payment support, automatic invoice balance & status recalculation, duplicate confirmed reference guard, staff verification workflow, and printable Official Receipts.
- **Bulk Operations**: Filter Bills with consolidated printable invoice list, CSV/Excel Meter Reading Import with row-level validation preview & downloadable error reports, and resumable Bulk Invoice Generation.
- **Collection Reports**: Yearly collections grouped by zone (confirmed payments only), 12-month summary table, and PDF / Excel / CSV exports.
- **Settings & Maintenance Mode**: Configurable Company Info, VAT/Discounts/Penalties (non-combining discount policy), and persistent Maintenance Mode restricting non-admin access.

---

## Setup Instructions

### 1. Create a Supabase Project & Run Migrations

Open your Supabase project's **SQL Editor** and run the migration scripts in exact order:

1. [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql)
2. [`supabase/migrations/002_rls_and_security.sql`](supabase/migrations/002_rls_and_security.sql)
3. [`supabase/migrations/003_functions_and_triggers.sql`](supabase/migrations/003_functions_and_triggers.sql)
4. [`supabase/migrations/004_seed_data.sql`](supabase/migrations/004_seed_data.sql) *(optional development sample data)*

*(Optional)* Deploy the Edge Function [`supabase/functions/bulk-billing/index.ts`](supabase/functions/bulk-billing/index.ts) via Supabase CLI:
```bash
supabase functions deploy bulk-billing
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your Supabase project credentials (never expose the `service_role` or secret key in the frontend):

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key-here
```

### 3. Create the First Administrator Account

1. Start the app (`npm run dev`).
2. Click **Register authorized staff account** on the login screen.
3. The first user registered in `public.profiles` is automatically assigned the `admin` role by the `handle_new_user()` trigger. Subsequent users default to `staff`.

### 4. Local Development & Verification

```bash
npm install
npm run dev        # Start local dev server
npm run typecheck  # Run vue-tsc strict typechecking
npm run test       # Run Vitest unit tests
npm run build      # Production build check
```
