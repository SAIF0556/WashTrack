# WashTrack — Product Requirements Document (PRD)
## Laundry Collection, Ledger & Shop Management App

_Last updated: 2026-12-31 · Tagline: "Track every wash. Deliver on time."_

---

# 1. Product Overview

**WashTrack** is an offline-first mobile and web application built with React Native and Expo for local laundry shops and pickup/delivery workers. It handles daily garment intake, configurable pricing, return scheduling, customer payment ledgers (**Hisab**), shop operating expenses, business analytics, and an optional shop-front QR self-intake workflow.

Core principles:
- **Offline-first, cloud-synced**: Every write commits immediately to on-device SQLite (`washtrack.db`) and syncs automatically to Supabase when connectivity returns.
- **Zero-friction intake**: Fast tapping, large touch targets, minimal typing, and customer reuse.
- **Safe for busy shops**: Optional Google SSO login (with local-only mode), shared-phone account isolation, and optional async customer QR drop-offs approved by the owner when free.

---

# 2. Target Users

## Primary User
- Local laundry shop owners
- Laundry pickup/delivery workers
- Small dry-cleaning and hostel/PG laundry businesses

## Secondary User (Optional QR Self-Intake)
- Walk-in customers scanning the shop-front QR code in a mobile browser (no app installation required)

## User Characteristics
- Non-technical
- Needs extremely fast one-handed data entry on a phone
- Often works with intermittent or unreliable internet

---

# 3. Implemented Features

## 3.1 Core Orders & Customer Management
- **Customer Intake & Reuse** (`NewOrderScreen.js`): Search existing customers by name, phone number, or identification (e.g., room/flat) and auto-fill details while reusing the existing customer UUID.
- **Garment Quantity Steppers**: `+` / `-` counters (`0–25` per category) for Uppers, Lowers, Bedsheets, and Jackets with live garment count and `₹` total calculation.
- **Configurable Shop Rate Card** (`ShopSettingsScreen.js`): Prices are stored per shop in `shop_settings` (defaults: Uppers `₹10`, Lowers `₹10`, Bedsheets `₹20`, Jackets `₹20`) instead of hardcoded values.
- **Orders Dashboard** (`DashboardScreen.js`): Lists active orders sorted by nearest return date with search, `All` / `Pending` / `Returned` filter chips, payment due indicators, sync status pill, optional pending QR approval banner, and a bottom-right `+` FAB.
- **Order Details** (`OrderDetailScreen.js`): View customer info, itemized garment counts, intake/return dates, notes, toggle `PENDING` / `RETURNED`, record full payment (`Mark Paid`), and soft-delete orders.
- **Optional Paid at Intake**: Mark an order as paid immediately during creation (creates a corresponding `hisab_payments` entry).

## 3.2 Navigation & Design System
- **Icon-Only 5-Tab Bottom Bar** (`AppNavigator.js`): `Orders`, `Calendar`, `Hisab`, `Expenses`, and `Analytics` using filled/outline `Ionicons` with accessibility labels and no tab text labels.
- **Brand Identity**: Indigo (`#4F46E5`) primary palette with Emerald (`#10B981`), Amber (`#F59E0B`), and Red (`#EF4444`) semantic states; WashTrack logo wired into `assets/icon.png`, `assets/adaptive-icon.png`, `assets/splash-icon.png`, and `assets/favicon.png`.
- **GitHub Media**: Repository banner/social preview, 4-screen mobile showcase, and QR flow diagram under [docs/media/](media/).

## 3.3 Schedule Calendar (`CalendarScreen.js`)
- Interactive monthly calendar grid with month navigation (`<` / `>`).
- Color-coded date indicators (Amber dot for pending returns due, Emerald dot when all returns for that day are completed).
- Tapping any date displays that day's return agenda; tapping an order opens `OrderDetailScreen`.

## 3.4 Customer Hisab / Ledger (`HisabScreen.js`)
- Top summary showing total **To Collect** vs. **Collected**.
- Search and filter chips (`All` / `Unpaid` / `Settled`).
- Per-customer ledger with full or partial payment recording (`recordHisabPayment`).
- **Derived balance & advance credit rules**:
  - `paid_amount` on live orders is deterministically recomputed from `hisab_payments` (never naively accumulated), so payments recorded across multiple devices never overwrite each other.
  - Payments linked to a live order fill that order first; overflow and unlinked lump-sum payments enter a pool applied oldest-intake-first.
  - Overpayments remain as unapplied **customer credit** and apply to future orders.
  - Deleting a paid order redistributes its payment to the customer's remaining unpaid orders.

## 3.5 Shop Expenses (`ExpensesScreen.js`)
- Track daily operational spend across categories: `Supplies`, `Utilities`, `Transport`, `Staff`, and `Other`.
- Category filter chips, live total spend header, modal add form (title, amount, category, optional note), and soft-delete with confirmation.

## 3.6 Business Analytics (`AnalyticsScreen.js`)
- Period switcher: `Last 7 Days`, `This Month`, and `All Time`.
- 2×2 KPI summary: **Revenue**, **Expenses**, **Net Profit**, and **Orders** (with returned count).
- **Hisab Collection Rate** progress bar (`Collected` vs. `Due`).
- **Garment Volume Mix** breakdown (Uppers, Lowers, Bedsheets, Jackets).
- **Expenses by Category** summary.

## 3.7 Auth, Offline-First Storage & Supabase Sync
- **Google SSO + Offline Mode** (`LoginScreen.js`, `AuthContext.js`, `supabase.js`):
  - Google OAuth PKCE flow redirecting to `washtrack://auth/callback`, persisted securely on-device with chunked `expo-secure-store` (or `localStorage` on web).
  - Optional **"Use Offline Without Account"** mode so the app works locally without signing in first; offline records are adopted into the cloud shop once the user connects Google SSO.
- **Account Isolation on Shared Devices**:
  - Sign-out runs a final sync, prompts for confirmation if unsent changes remain (`confirmAsync`), clears local data, and signs out locally (`scope: 'local'`).
  - Signing in with a different account wipes the previous account's synced data when the outbox is empty, or blocks with `ACCOUNT_MISMATCH` and an explicit "Erase this phone's data" option when unsent changes exist.
- **Sync Engine Hardening** (`sync.js`, `db.js`, `queries.js`):
  - Client-generated UUID primary keys and `sync_outbox` queue with per-row `version` counter so edits made while an upload is in flight are never cleared prematurely.
  - Atomic multi-step local writes via `withWriteTransaction` (using `withTransactionAsync` for web compatibility).
  - Incremental cloud pulls paged by `(shop_id, updated_at, id)` using server-stamped `updated_at` triggers ([003_server_timestamps.sql](../supabase/migrations/003_server_timestamps.sql)) so offline-created records reach other devices even with clock skew or large shops.
  - Re-linking an already synced shop on app launch only queues un-adopted local records (no whole-shop re-upload).
  - Automatic sync triggers via `NetInfo` reconnect, `AppState` foregrounding, pull-to-refresh, and manual **Sync Now**.

## 3.8 Optional Shop-Front QR Self-Intake
- **Toggleable Feature**: Off by default; washerman enables it in `ShopSettingsScreen.js` (requires Google SSO/cloud link).
- **Unique Shop QR Code**: Renders a shop-specific QR code (`react-native-qrcode-svg`) pointing to `${EXPO_PUBLIC_WEB_BASE_URL}/drop/<shop_code>`, with a share-link button.
- **Zero-Install Customer Web Form** (`PublicDropoffScreen.js`, routed via `/drop/<shopCode>` or `?shop=<shopCode>` in `App.js`):
  - Loads public shop name and rate card safely via `SECURITY DEFINER` RPC `get_public_shop_by_code` (does not expose owner tokens/phone).
  - Remembers returning customer name/phone/ID in browser `localStorage`.
  - Submits via `submit_qr_dropoff` RPC, which validates `qr_enabled = true`, computes totals server-side from shop rates, and returns a daily drop token (e.g., `#01`).
- **Owner Approval Queue** (`DropoffApprovalsScreen.js`):
  - Realtime subscription triggers a local notification (`expo-notifications`) and updates the pending badge when new QR drop-offs arrive.
  - Owner can adjust garment counts (`+`/`-`) before approving into `customers` + `laundry_orders` (`source = 'qr'`) or rejecting.
  - Idempotent approval/rejection across retries and multiple devices.

## 3.9 Automated Tests
- Dependency-free Node test suite (`npm test` using `node:test`, `node:sqlite`, and stubs under `test/`) covering:
  - Schema initialization and atomic transactions
  - Outbox versioning and in-flight edit preservation
  - Server-timestamp incremental pulls and pagination
  - Multi-device payment allocation, overpayments/credit, and deleted-order redistribution
  - Idempotent QR drop-off approval/rejection
  - Shared-phone account switching, concurrent shop creation, and non-redundant adoption on app start

---

# 4. Database Architecture

## 4.1 Local SQLite (`washtrack.db`, WAL mode + Foreign Keys)
- `shop_settings`: `id`, `owner_id`, `shop_code`, `shop_name`, `phone_number`, `qr_enabled`, `uppers_price`, `lowers_price`, `bedsheets_price`, `jackets_price`, `expo_push_token`, `updated_at`
- `customers`: `id` (UUID), `shop_id`, `name`, `identification`, `phone_number`, `created_at`, `updated_at`, `deleted_at`
- `laundry_orders`: `id` (UUID), `shop_id`, `customer_id`, `uppers_count`, `lowers_count`, `bedsheets_count`, `jackets_count`, `total_clothes`, `total_amount`, `paid_amount`, `intake_date`, `return_date`, `returned`, `notes`, `source` (`'manual'` | `'qr'`), `created_at`, `updated_at`, `deleted_at`
- `hisab_payments`: `id` (UUID), `shop_id`, `customer_id`, `order_id`, `amount`, `note`, `paid_at`, `created_at`, `updated_at`
- `expenses`: `id` (UUID), `shop_id`, `title`, `category`, `amount`, `expense_date`, `note`, `created_at`, `updated_at`, `deleted_at`
- `sync_outbox`: `id`, `table_name`, `record_id`, `operation`, `payload`, `retry_count`, `last_error`, `created_at`, `version`
- `app_meta`: `key`, `value`

## 4.2 Cloud Postgres (Supabase)
Migrations live in `supabase/migrations/`:
- `001_initial_schema.sql`: Core tables (`shops`, `customers`, `laundry_orders`, `hisab_payments`, `expenses`, `dropoff_requests`), RLS policies, `get_public_shop_by_code` and `submit_qr_dropoff` RPCs, and Realtime publication on `dropoff_requests`.
- `002_harden_rls_and_indexes.sql`: Fixed `set_updated_at` `search_path`, revoked `is_shop_owner` from `anon`, optimized RLS `auth.uid()` initplans, and added FK covering indexes.
- `003_server_timestamps.sql`: Changed `updated_at` triggers to `BEFORE INSERT OR UPDATE` and added `(shop_id, updated_at, id)` composite indexes for paginated pulls.

---

# 5. Business & Data Integrity Rules

1. **Dynamic Shop Pricing**: `Total Amount = (Uppers × uppers_price) + (Lowers × lowers_price) + (Bedsheets × bedsheets_price) + (Jackets × jackets_price)`. On QR submission, the server recomputes totals from `shops.prices`.
2. **Minimum Garment Validation**: At least 1 garment (`total_clothes > 0`) is required to create or approve an order.
3. **Return Date**: Mandatory; defaults to intake date + 2 days and cannot be before today in the intake picker.
4. **Soft Deletes**: Deleting orders or expenses sets `deleted_at` so deletions propagate across synced devices.
5. **Derived Balances**: Order `paid_amount` and customer credit are always derived from `hisab_payments`.
6. **UUIDs & Idempotency**: All client-created records use UUID primary keys so retried uploads are safe upserts.
7. **Security**: Environment secrets live only in gitignored `.env` (`.env.example` is committed). All shop tables enforce owner-only RLS via `is_shop_owner(shop_id)`.

---

# 6. To-Do List & Roadmap

## 6.1 Immediate Release / Deployment Tasks
- [ ] Apply [003_server_timestamps.sql](../supabase/migrations/003_server_timestamps.sql) to the Supabase project (note: each device will perform a one-time full pull afterwards due to the updated cursor keys).
- [ ] Run final Android/iOS/Web bundle verification (`npx expo export --platform android`, `ios`, `web`) and merge/push `fix/sync-and-ledger` to `main`.
- [ ] Enable **Google** under Supabase **Authentication → Providers** with Google Cloud OAuth credentials and add `washtrack://auth/callback` to **Redirect URLs**.
- [ ] Host the Expo web build (`npx expo export --platform web`) and update `EXPO_PUBLIC_WEB_BASE_URL` in `.env` so shop-front QR links resolve to a live URL.
- [ ] End-to-end manual QA on two devices: create orders offline on Device A, reconnect, verify they appear on Device B; test Hisab payments, account switching, and a QR drop-off submission/approval.

## 6.2 Engineering & Reliability Follow-Ups
- [ ] **Sync batching & retry backoff**: Batch outbox uploads per table and add exponential backoff on repeated upload failures.
- [ ] **QR RPC hardening** (new migration): Add rate limiting and input caps on `submit_qr_dropoff`, fix the concurrent daily `token_number` race condition, and compute daily token resets using the IST (`Asia/Kolkata`) day boundary.
- [ ] **Server-side push notifications**: Trigger Expo Push Service notifications via a Supabase Edge Function / DB webhook on `dropoff_requests` insert (so alerts arrive even when the app is closed), configure EAS `projectId`, and replace deprecated notification-handler keys.
- [ ] **Web UX parity**: Replace remaining `Alert.alert` calls across screens (currently only sign-out uses `src/lib/confirm.js`) and add a web-compatible date picker in `NewOrderScreen.js`.
- [ ] **UI state polish**:
  - Refresh `DashboardScreen` / `HisabScreen` / `AnalyticsScreen` automatically after a background sync finishes (not only on focus/manual refresh).
  - Avoid resetting unsaved `ShopSettingsScreen` form edits when a background sync updates `shop`.
  - Add duplicate-customer detection/prevention when creating customers with matching names manually.
- [ ] **UI & E2E tests**: Expand beyond the data-layer test suite (e.g., component tests for intake, Hisab settlement, and QR approval screens).

## 6.3 Future Product Enhancements
- [ ] **Edit Order flow**: Allow editing garment counts, return date, notes, and customer details on existing orders with automatic total & Hisab recalculation.
- [ ] **Customer order history & sorting options**: Sort orders by recently added, nearest return date, pending, or returned; view a customer's full order and payment history inside `Hisab`.
- [ ] **Printable Shop QR Poster export**: Generate a ready-to-print A4 poster/sticker (PNG/PDF) with the WashTrack logo, shop name, rate card, and QR code.
- [ ] **WhatsApp receipts & pickup alerts**: One-tap WhatsApp message (*"Your order is ready — balance ₹X"*) and optional customer read-only status/Hisab lookup page.
- [ ] **Service & pricing expansion**: Dynamic custom garment items, ironing/dry-cleaning service tiers, weight-based pricing, per-customer discounts, and multi-shop support.
