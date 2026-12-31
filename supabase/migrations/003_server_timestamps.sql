-- Stamp updated_at with server time on INSERT as well as UPDATE.
--
-- The app uploads with upsert. For a record the server has not seen yet that is
-- an INSERT, and the previous BEFORE UPDATE triggers did not fire, so the row
-- kept the client's updated_at: the moment it was created on the phone, which
-- can be days old for work done offline. Other devices pull "updated_at newer
-- than my cursor" and skipped those rows permanently. With these triggers every
-- stored updated_at is server time, which the app's pull cursor relies on.

DROP TRIGGER IF EXISTS trg_shops_updated_at ON public.shops;
CREATE TRIGGER trg_shops_updated_at
  BEFORE INSERT OR UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_laundry_orders_updated_at ON public.laundry_orders;
CREATE TRIGGER trg_laundry_orders_updated_at
  BEFORE INSERT OR UPDATE ON public.laundry_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_hisab_payments_updated_at ON public.hisab_payments;
CREATE TRIGGER trg_hisab_payments_updated_at
  BEFORE INSERT OR UPDATE ON public.hisab_payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_dropoff_requests_updated_at ON public.dropoff_requests;
CREATE TRIGGER trg_dropoff_requests_updated_at
  BEFORE INSERT OR UPDATE ON public.dropoff_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Incremental pulls page through (shop_id, updated_at, id).
CREATE INDEX IF NOT EXISTS idx_customers_shop_updated_id ON public.customers (shop_id, updated_at, id);
CREATE INDEX IF NOT EXISTS idx_orders_shop_updated_id ON public.laundry_orders (shop_id, updated_at, id);
CREATE INDEX IF NOT EXISTS idx_hisab_shop_updated_id ON public.hisab_payments (shop_id, updated_at, id);
CREATE INDEX IF NOT EXISTS idx_expenses_shop_updated_id ON public.expenses (shop_id, updated_at, id);
