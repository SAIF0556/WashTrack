# Sync, ledger and account-safety fixes

_2026-12-23 · branch `fix/sync-and-ledger` · owner S M Saif. Status lines are updated as work lands._

## Goal

WashTrack saves everything to on-device SQLite first and syncs it to Supabase later. Seven defects in that path can silently lose edits, hide records from other devices, show wrong balances, duplicate QR orders, or show one account's data to another account on a shared phone. This plan fixes all seven and adds a small dependency-free test suite for the data layer so these paths stay covered.

## Brief for the implementer

- **Scope:** W-0 to W-8, in order. W-0 (test harness) comes first so every later item can land with a test. Leave the medium/low items listed under "Out of scope" alone.
- **Hard constraints:**
  - Do not edit `supabase/migrations/001_*.sql` or `002_*.sql`; server changes go in a new `003_*.sql`.
  - Add no runtime or dev dependencies. Tests use Node's built-in `node:test` and `node:sqlite` (Node ≥ 22.13).
  - Every local write must go through `withWriteTransaction` (added in W-1). Functions called *inside* a write transaction take the `db` handle as an argument and must never call `withWriteTransaction` themselves (that would deadlock the queue).
  - Use `db.withTransactionAsync`, not `withExclusiveTransactionAsync`; the exclusive variant is not supported on web.
  - Keep screen layout and copy unchanged except where an item says otherwise.
- Commit after each work item, once its tests pass. Never push.

## Baseline

| Project | Lint | Typecheck | Tests | Bundle |
|---|---|---|---|---|
| WashTrack (repo root) | none configured | none (plain JS) | none | `expo export --platform android` succeeds, 4.62 MB Hermes bundle |

No checks were failing before this work, because there were none to fail.

## How to verify

Run from the repo root:

```bash
npm test
```

Green means every test passes. (`npm test` runs `node --test` with the stub loader in `test/setup.mjs`.)

```bash
CI=1 EXPO_OFFLINE=1 npx expo export --platform android --output-dir /tmp/washtrack-export
```

Green means the bundle builds with no errors.

Manual, needs a Supabase project: apply `supabase/migrations/003_server_timestamps.sql` (SQL editor or `supabase db push`), then sign in on two devices and create an order on one while the other is offline.

## Work items

### W-0 · prerequisite · tests — Dependency-free test harness for the data layer
- **Status:** Done. `npm test` runs a smoke suite; the fake server lives in `test/fake-supabase.mjs`.
- **Where:** new `test/` folder; `package.json` scripts.
- **Problem:** there are no tests. The sync and ledger code handles money.
- **Fix:**
  - `test/setup.mjs` registers module hooks (`node:module` `register`). The hooks:
    - resolve extensionless relative imports by appending `.js`;
    - load files under `src/` as ES modules;
    - map `expo-sqlite`, `react-native-get-random-values`, `react-native`, `expo-secure-store` and `src/lib/supabase.js` to stubs in `test/stubs/`.
  - The `expo-sqlite` stub wraps an in-memory `node:sqlite` `DatabaseSync` in the async API the app uses: `execAsync`, `runAsync`, `getFirstAsync`, `getAllAsync`, `withTransactionAsync`. It binds `undefined` as `NULL` and booleans as `0`/`1`.
  - The supabase stub is a small in-memory fake. It supports `from().select/eq/gte/or/order/limit/maybeSingle/single/upsert/update/insert`, and `rpc` is not needed. It has a configurable `maxRows` cap so tests can mimic the server's row limit.
  - Add the script `"test": "node --no-warnings --test --import ./test/setup.mjs test/"`.
- **Test:** a smoke test that runs `initDB()` and creates a customer.
- **Files:** `test/setup.mjs`, `test/hooks.mjs`, `test/stubs/*.js`, `test/fake-supabase.mjs`, `test/helpers.mjs`, `package.json`, `README.md`
- **Effort:** medium

### W-1 · high · data loss — Outbox deletes edits made while an upload is in flight
- **Status:** Done. Covered by `test/outbox.test.mjs`; both tests failed before the change.
- **Where:** `src/database/queries.js:28-41` (`enqueueSync`), `src/services/sync.js:146-164` (`flushOutbox`), `src/database/db.js:104-120` (`sync_outbox` table)
- **Problem:** re-enqueueing a record updates the existing outbox row in place (`ON CONFLICT(table_name, record_id) DO UPDATE SET payload = …`) and keeps its `id`. `flushOutbox` reads the row and uploads it. If the record is edited while the upload is in flight, the newer payload lands in the same row. After the upload succeeds, `removeOutboxItem(item.id)` deletes that row, including the unsent newer payload. The next pull then overwrites the local edit with the older server copy.
- **Impact:** for example, saving an order and marking it paid within one slow upload loses the "paid" change with no error.
- **Fix:**
  - Add `version INTEGER NOT NULL DEFAULT 0` to `sync_outbox`. Create it in the table and add it to existing databases with `ensureColumn`.
  - `enqueueSync` sets `version = sync_outbox.version + 1` on conflict.
  - `flushOutbox` deletes with `WHERE id = ? AND version = ?`, using the version it read.
  - The same check applies to `markOutboxError`, so a stale error is not attached to a newer payload.
- **Test:** read the outbox, re-enqueue the same record, run the removal for the old version, and assert that the row and its new payload remain. Also an end-to-end version: the fake upsert triggers an edit mid-flight, and after `flushOutbox` the outbox still holds the edit.
- **Files:** `src/database/db.js`, `src/database/queries.js`, `src/services/sync.js`, `test/outbox.test.mjs`
- **Effort:** small

### W-2 · high · data integrity — Multi-step local writes are not atomic
- **Status:** Done.
  - All local writes go through `withWriteTransaction`; the only direct `getDB()` uses left are reads.
  - Covered by `test/transactions.test.mjs`; the rollback test failed before the change.
  - Side effect: `createLaundryOrder` now inserts `paid_amount = 0` and lets the intake payment set it. Before, it inserted the paid amount and then added the payment again, capped at the total. W-5 replaces this logic anyway.
- **Where:**
  - `src/database/queries.js:331-381`: `createLaundryOrder` inserts the order, records a payment, then enqueues.
  - `src/database/queries.js:437-505`: `recordHisabPayment` writes up to N order updates and N+1 enqueues.
  - `src/database/queries.js:153-242`: `adoptLocalRecordsForShop`.
  - `src/services/sync.js:229-345`: pull loops write row by row.
- **Problem:** there are no transactions anywhere (`grep -rn withTransactionAsync src` finds nothing). A crash or error between statements can leave a row saved locally but never enqueued, so it never syncs, or half of a payment allocation applied.
- **Fix:**
  - Add `withWriteTransaction(task)` to `db.js`. It serializes all writers on one promise queue and runs `task(db)` inside `db.withTransactionAsync`, so two writers never try to open nested transactions on the shared connection.
  - Split each public write in `queries.js` into an internal `…Tx(db, …)` helper and a public wrapper that calls `withWriteTransaction`.
  - `pullFromCloud` does its network reads outside the queue and applies each table's rows in one write transaction. That transaction includes the "skip rows with pending local edits" check, so a local edit cannot slip in between the check and the write.
- **Test:**
  - Make the outbox insert throw (e.g. drop `sync_outbox` in a test DB) and assert the order insert was rolled back.
  - Start two writes at the same moment and assert both succeed. Today this fails with "cannot start a transaction within a transaction".
- **Files:** `src/database/db.js`, `src/database/queries.js`, `src/services/sync.js`, `test/transactions.test.mjs`
- **Effort:** medium

### W-3 · high · sync — Records created offline are invisible to other devices
- **Status:** Done (client). `test/pull.test.mjs` failed before the change.
  - Migration `003_server_timestamps.sql` also adds `(shop_id, updated_at, id)` indexes for the paged pull.
  - **The migration still has to be applied to the Supabase project.**
- **Where:**
  - `supabase/migrations/001_initial_schema.sql`: the triggers at 28-30, 62-64, 91-93, 110-112, 130-132 and 157-159 are `BEFORE UPDATE` only.
  - `src/services/sync.js:182-189, 347`: the pull cursor comes from the device clock.
- **Problem:**
  - Uploads use `upsert`. For a new row that is an `INSERT`, so the `BEFORE UPDATE` trigger does not run and `updated_at` keeps the client's value: the time the record was created, possibly days ago while offline.
  - Other devices pull `updated_at > last_synced − 60 s`, where `last_synced` is their own clock. They skip such rows permanently. Clock skew between phones causes the same miss.
- **Fix:**
  - **Server:** new migration `003_server_timestamps.sql` that recreates each `trg_*_updated_at` trigger as `BEFORE INSERT OR UPDATE`. Every stored `updated_at` is then server time.
  - **Client:** keep one cursor per table, under the meta key `pull_cursor_v2:<shopId>:<table>`. The cursor is the largest server `updated_at` actually received. Each pull starts at cursor − 60 s, to cover transactions that commit out of order; re-pulled rows are idempotent.
  - The new keys force one full re-download per device after the update. That heals rows already missed.
  - `last_synced_<shopId>` is still written, for the "Last synced" label only.
- **Test:** the fake server stamps rows with its own clock. Create a row with an old client `updated_at` after device B's last pull, and assert B's next pull receives it. Also assert that the cursor advances to the server's maximum, not the device clock.
- **Files:** `supabase/migrations/003_server_timestamps.sql` (new), `src/services/sync.js`, `test/pull.test.mjs`
- **Effort:** small

### W-4 · high · sync — First download silently stops at the server row limit
- **Status:** Done. `test/pagination.test.mjs` failed before the change. The request URL was checked against the installed postgrest-js: `+` is encoded as `%2B`.
- **Where:** `src/services/sync.js:221-223, 245-247, 301-303, 323-325`
- **Problem:** each table is fetched with one unordered, unpaginated `select('*')`. The Supabase API caps responses at its "max rows" setting (1,000 by default) without an error. The pull then marks the sync complete, so the remaining rows are never fetched on that device.
- **Impact:** a new device or a reinstall at a shop with more than 1,000 orders shows only part of its history, and the balances are wrong.
- **Fix:**
  - Add `fetchChangedRows(table, shopId, since)` using keyset pagination: order by `updated_at, id`, page size 500.
  - Pages after the first use `or(updated_at.gt."<ts>",and(updated_at.eq."<ts>",id.gt.<id>))`. The double quotes are required because timestamps contain reserved characters.
  - Stop only when a page comes back **empty**, so a server cap below 500 cannot truncate the result either.
- **Test:** the fake server's `maxRows` is set to 100, with 1,250 orders. After `pullFromCloud`, the local DB has 1,250 orders.
- **Files:** `src/services/sync.js`, `test/pagination.test.mjs`
- **Effort:** small

### W-5 · high · money — Order balances drift from the payment ledger
- **Status:** Done (D-1 = credit). `test/ledger.test.mjs`: 4 of 5 tests failed before the change; the oldest-first test guards behaviour that already worked.
  - Hisab "Collected" now sums every payment received, credit included.
  - The first pull after the update can correct `paid_amount` on orders whose server copy is stale. Those orders are queued for upload once.
- **Where:** `src/database/queries.js:437-505` (`recordHisabPayment`), `:455` (cap), `:466-487` (lump-sum allocation), `:507-526` (`getCustomerHisabLedger`)
- **Problem:** `laundry_orders.paid_amount` is a stored running total that each device updates and uploads as part of the whole row.
  - When two devices record payments on the same order, the last upload wins, and one payment no longer counts toward the order.
  - A payment above an order's due is stored in full in `hisab_payments` but capped on the order (`Math.min(order.total_amount, …)`).
  - A lump-sum payment above all dues is dropped silently.
  - Deleting an order keeps its payments, but nothing reallocates them.
- **Fix:**
  - Make `paid_amount` a value derived from `hisab_payments` and live orders, computed by one deterministic function, `recomputeCustomerAllocationsTx(db, customerId)`:
    1. Walk the customer's payments sorted by (`paid_at`, `created_at`, `id`).
    2. A payment linked to a live order fills that order first. The excess, and any unlinked payment or payment linked to a deleted order, goes into a pool.
    3. The pool fills live orders oldest first, sorted by (`intake_date`, `created_at`, `id`).
    4. Whatever is left is the customer's credit.
  - Every device computes the same result from the same rows, so devices converge without conflicts.
  - Call it after creating, paying or deleting an order, and after each pull for every customer whose orders or payments changed.
  - Only orders whose `paid_amount` actually changes are re-enqueued, which avoids upload ping-pong.
  - `getCustomerHisabLedger` reports `total_paid` as the sum of payments, plus `balance_due = max(0, billed − paid)` and `credit = max(0, paid − billed)`.
  - The Hisab screen shows a "Credit ₹X" badge instead of "SETTLED" when the credit is positive.
- **Test:**
  - Two payments for one order recorded "on two devices" (rows inserted in either order) give the same `paid_amount`.
  - An overpayment becomes credit, and a new order consumes that credit.
  - Deleting a paid order moves its payment to the next unpaid order.
  - A lump sum is allocated oldest first.
- **Files:** `src/database/queries.js`, `src/services/sync.js`, `src/screens/HisabScreen.js`, `test/ledger.test.mjs`
- **Effort:** medium

### W-6 · high · duplicates — Approving a QR drop-off can create two orders
- **Status:** Done. `test/dropoff.test.mjs`: all 4 tests failed before the change.
  - **Known leftover:** when the request turns out to be rejected elsewhere, a customer created during that attempt stays behind with no orders. Harmless but visible in search.
  - When two devices approve the same request, the order keeps the customer from whichever device uploads last.
- **Where:** `src/services/sync.js:385-430` (`approveDropoffRequest`), `:432-439` (`rejectDropoffRequest`)
- **Problem:** approval creates a local order with a random id and then marks the request `approved`. If that update fails, for example on a network drop, the order already exists, and tapping Approve again creates a second one. Two devices approving the same request also create two orders. Rejecting does not check that the request is still pending.
- **Fix:**
  - Use the request's id as the laundry order's id. Inside one write transaction, create the customer and order only if no order with that id exists. Retries and other devices then converge on one row.
  - Then mark the request approved with `.eq('status', 'pending')` and `.select()`. If no row changed, read the current status:
    - `approved`: done, because the same id merges with the other device's order.
    - `rejected` or missing: soft-delete the local order and throw `"This drop-off was already rejected."`.
  - Rejecting also uses `.eq('status', 'pending')`. If no row changed and the request is `approved`, throw `"This drop-off was already approved."`.
  - `DropoffApprovalsScreen` shows these messages instead of the generic error.
- **Test:**
  - Approval succeeds locally, but the status update fails. A second approval leaves exactly one order.
  - A request already approved elsewhere leaves one order.
  - A request already rejected elsewhere leaves no live order and raises the message.
- **Files:** `src/services/sync.js`, `src/database/queries.js` (optional `id` on order create), `src/screens/DropoffApprovalsScreen.js`, `test/dropoff.test.mjs`
- **Effort:** small

### W-7 · high · privacy — Another Google account on the same phone sees and inherits the previous account's data
- **Status:** Done (D-2 = erase on sign-out, D-3 = block and offer erase).
  - Data-layer behaviour is covered by `test/account.test.mjs`, which could not even load before the change.
  - The UI parts (sign-out confirmation, Login screen message and erase action) were checked by building the Android and web bundles, but not tested by hand.
  - **Known leftover:** after a session expires, "Use Offline Without Account" still opens the previous account's local data. This is kept on purpose so an owner can keep working offline.
- **Where:**
  - `src/database/queries.js:383-392` and the other read queries: no `shop_id` filter.
  - `src/context/AuthContext.js:324-331`: `signOut` keeps all local data, and ignores `signOut` errors.
  - `src/services/sync.js:79-107`: the new-shop path reuses `localShop.shop_code`.
  - `src/context/AuthContext.js:88-114`: `syncNow` trusts the local shop's owner.
- **Problem:**
  - After account A signs out and account B signs in, every screen shows A's orders and payments.
  - B's new shop tries to reuse A's `shop_code`, which is unique, so creating it fails.
  - A's queued uploads are rejected by row-level security on every sync, indefinitely.
  - `supabase.auth.signOut()` can fail offline and leave the stored session behind while the UI shows signed-out.
- **Fix:**
  - **`wipeLocalDataTx(db)`:** deletes all customers, orders, payments, expenses, outbox rows and meta, and resets `shop_settings` to the `local-shop` default.
  - **Sign-out** (Shop Settings button):
    - Try a final sync.
    - If changes are still queued, ask for confirmation through a new cross-platform `confirmAsync` helper (`window.confirm` on web, `Alert` on native): "N changes haven't uploaded and will be removed from this phone."
    - Then wipe local data and sign out with `scope: 'local'`, so the session is cleared even offline.
  - **Sign-in guard:** `ensureCloudShopForUser` checks `localShop.owner_id`. If it is set and differs from the signing-in user:
    - With an empty outbox, it wipes and continues; that data is already in the cloud.
    - Otherwise it throws `ACCOUNT_MISMATCH`. `AuthContext` signs the new account out and shows a message on the Login screen, with an "Erase this phone's data" action behind a confirmation.
  - `syncNow` re-runs `ensureCloudShopForUser` whenever the local shop's owner differs from the session user.
  - **New shop code:** generated fresh unless the local shop already belongs to this user. On a unique violation, the existing shop is re-read by owner, or a new code is generated (up to 3 tries). Concurrent calls share one in-flight promise.
- **Test:**
  - Seed data for owner A, then call `ensureCloudShopForUser` for user B with an empty outbox: local data is gone and B's shop is created with a new code.
  - The same with a non-empty outbox throws `ACCOUNT_MISMATCH` and keeps the data.
  - Two concurrent calls for a new user create exactly one shop.
- **Files:** `src/database/queries.js`, `src/services/sync.js`, `src/context/AuthContext.js`, `src/lib/confirm.js` (new), `src/screens/ShopSettingsScreen.js`, `src/screens/LoginScreen.js`, `test/account.test.mjs`
- **Effort:** medium

### W-8 · high · sync cost — Every app start re-uploads the whole shop
- **Status:** Done.
  - `test/adopt.test.mjs`: both tests failed before the change.
  - A probe that previously re-queued 6 of 6 records after a clean sync now re-queues 0.
- **Where:** `src/database/queries.js` (`adoptLocalRecordsForShopTx`). It is called from `linkLocalShop` in `src/services/sync.js`, which `ensureCloudShopForUser` runs on every signed-in app start and every reconnect (`initCloud` in `src/context/AuthContext.js`).
- **Problem:** the function reassigned rows with no shop to the cloud shop, then re-queued **every** row of the shop for upload, not only the ones it had just adopted.
- **Impact:**
  - Each launch re-uploads the whole shop, one request per row.
  - Because the server stamps `updated_at` (W-3), every other device then re-downloads all of it.
- **Fix:**
  - For each table, read the rows with `shop_id IS NULL OR shop_id = 'local-shop'` first, reassign them, and queue only those.
  - Rows already linked to the shop are queued by their own writes.
- **Upgrade safety:** the old version re-pushed every local row on each online launch. Before this update ships, the server therefore already matches each phone, and the one-time full re-download from W-3 cannot overwrite local data with an older copy.
- **Test:**
  - After a clean sync, linking again queues nothing.
  - Records made offline before sign-in are queued exactly once, carry the cloud shop id, and are not queued again on the next link.
- **Files:** `src/database/queries.js`, `test/adopt.test.mjs`
- **Effort:** small

## Open decisions

Implementation proceeds with the recommended option for each decision. To choose differently, change the affected item before or after it lands; each item is committed separately.

| ID | Question | Options | Recommended |
|---|---|---|---|
| D-1 | What happens when a customer pays more than they owe? | (a) Keep the extra as customer credit, applied to their next orders automatically. (b) Refuse payments above the balance due. | (a). It matches how advance payments work at a shop counter, and nothing is ever silently dropped. |
| D-2 | What happens to this phone's data on sign-out? | (a) Final sync, then confirm if anything is still unsent, then erase local data. (b) Keep it, and filter every query by shop. | (a). It is simpler and leaves nothing behind for the next person; synced data stays in the cloud. |
| D-3 | A different account signs in while the phone holds the previous account's unsent changes (e.g. after a session expired). | (a) Block, explain, and offer "Erase this phone's data". (b) Erase silently and continue. | (a). No data is lost without someone choosing it. |
| D-4 | How to run tests? | (a) Node's built-in runner plus `node:sqlite` and stubs: no new packages. (b) Add `jest-expo` and the related dev dependencies. | (a). No install, fast, and it covers the data layer. UI tests can come later with (b). |

## Human steps (cannot be done from the repo)

- Apply `003_server_timestamps.sql` to the Supabase project before shipping the app update. Until then, the client fixes still work but W-3 is only half done.
- After the update, each device re-downloads its shop data once (new cursor keys). This is expected.

## Out of scope / rejected

- **Batching uploads per table and backing off on repeated failures.** Medium priority; separate change.
- **Rate limiting and caps on the public QR RPC, token race, IST day boundary.** Medium priority; separate migration.
- **Server-side push for QR drop-offs, EAS `projectId`, deprecated notification-handler keys.** Medium priority.
- **Web `Alert.alert` no-ops across all screens, and the date picker on web.** Medium priority. Only the sign-out confirmation gets the new `confirmAsync` helper here; other screens can adopt it later.
- **Shop Settings form reset on sync, Orders list not refreshing after sync, duplicate customers by name.** Medium priority.
- **Scoping every query by `shop_id`.** Rejected in favour of erasing on account change (D-2), which removes the same leak with a far smaller diff.
- **Using `withExclusiveTransactionAsync`.** Rejected: not supported on web.
