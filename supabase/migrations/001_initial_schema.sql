-- WashTrack Initial Schema, RLS Policies, Triggers & Public QR RPCs

-- 1. Helper: automatic updated_at timestamp
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Shops table (1 shop per authenticated washerman owner)
CREATE TABLE IF NOT EXISTS public.shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  shop_code text NOT NULL UNIQUE,
  shop_name text NOT NULL,
  phone_number text,
  qr_enabled boolean NOT NULL DEFAULT false,
  prices jsonb NOT NULL DEFAULT '{"uppers": 10, "lowers": 10, "bedsheets": 20, "jackets": 20}'::jsonb,
  expo_push_token text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_shops_updated_at
  BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Ownership helper for RLS
CREATE OR REPLACE FUNCTION public.is_shop_owner(target_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shops s
    WHERE s.id = target_shop_id
      AND s.owner_id = auth.uid()
  );
$$;

-- 4. Customers table
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  name text NOT NULL,
  identification text,
  phone_number text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_customers_shop_updated ON public.customers (shop_id, updated_at);

CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Laundry Orders table
CREATE TABLE IF NOT EXISTS public.laundry_orders (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  uppers_count integer NOT NULL DEFAULT 0 CHECK (uppers_count >= 0),
  lowers_count integer NOT NULL DEFAULT 0 CHECK (lowers_count >= 0),
  bedsheets_count integer NOT NULL DEFAULT 0 CHECK (bedsheets_count >= 0),
  jackets_count integer NOT NULL DEFAULT 0 CHECK (jackets_count >= 0),
  total_clothes integer NOT NULL CHECK (total_clothes > 0),
  total_amount integer NOT NULL CHECK (total_amount >= 0),
  paid_amount integer NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  intake_date timestamptz NOT NULL DEFAULT now(),
  return_date timestamptz NOT NULL,
  returned boolean NOT NULL DEFAULT false,
  notes text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'qr')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_orders_shop_updated ON public.laundry_orders (shop_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_orders_shop_return ON public.laundry_orders (shop_id, return_date);

CREATE TRIGGER trg_laundry_orders_updated_at
  BEFORE UPDATE ON public.laundry_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Hisab Payments (customer payment ledger)
CREATE TABLE IF NOT EXISTS public.hisab_payments (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.laundry_orders(id) ON DELETE SET NULL,
  amount integer NOT NULL CHECK (amount > 0),
  note text,
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hisab_shop_updated ON public.hisab_payments (shop_id, updated_at);

CREATE TRIGGER trg_hisab_payments_updated_at
  BEFORE UPDATE ON public.hisab_payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. Shop Expenses
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'Supplies',
  amount integer NOT NULL CHECK (amount > 0),
  expense_date timestamptz NOT NULL DEFAULT now(),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_expenses_shop_updated ON public.expenses (shop_id, updated_at);

CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. QR Customer Drop-Off Requests (pending owner approval)
CREATE TABLE IF NOT EXISTS public.dropoff_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  token_number text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text,
  identification text,
  uppers_count integer NOT NULL DEFAULT 0 CHECK (uppers_count >= 0),
  lowers_count integer NOT NULL DEFAULT 0 CHECK (lowers_count >= 0),
  bedsheets_count integer NOT NULL DEFAULT 0 CHECK (bedsheets_count >= 0),
  jackets_count integer NOT NULL DEFAULT 0 CHECK (jackets_count >= 0),
  total_clothes integer NOT NULL CHECK (total_clothes > 0),
  total_amount integer NOT NULL CHECK (total_amount >= 0),
  return_date timestamptz NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dropoff_shop_status ON public.dropoff_requests (shop_id, status, created_at DESC);

CREATE TRIGGER trg_dropoff_requests_updated_at
  BEFORE UPDATE ON public.dropoff_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. Enable Row-Level Security
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laundry_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hisab_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dropoff_requests ENABLE ROW LEVEL SECURITY;

-- Shops policies
CREATE POLICY shops_owner_select ON public.shops
  FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY shops_owner_insert ON public.shops
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY shops_owner_update ON public.shops
  FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY shops_owner_delete ON public.shops
  FOR DELETE TO authenticated USING (owner_id = auth.uid());

-- Customers policies
CREATE POLICY customers_owner_all ON public.customers
  FOR ALL TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

-- Laundry Orders policies
CREATE POLICY orders_owner_all ON public.laundry_orders
  FOR ALL TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

-- Hisab Payments policies
CREATE POLICY hisab_owner_all ON public.hisab_payments
  FOR ALL TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

-- Expenses policies
CREATE POLICY expenses_owner_all ON public.expenses
  FOR ALL TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

-- Drop-off Requests policies (owner manages; public submits via RPC)
CREATE POLICY dropoff_owner_all ON public.dropoff_requests
  FOR ALL TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

-- 10. Safe Public RPCs for the Shop-Front QR Customer Web Form
CREATE OR REPLACE FUNCTION public.get_public_shop_by_code(p_shop_code text)
RETURNS TABLE (
  id uuid,
  shop_code text,
  shop_name text,
  prices jsonb,
  qr_enabled boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.shop_code, s.shop_name, s.prices, s.qr_enabled
  FROM public.shops s
  WHERE s.shop_code = lower(trim(p_shop_code))
    AND s.qr_enabled = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_shop_by_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_shop_by_code(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_qr_dropoff(
  p_shop_code text,
  p_customer_name text,
  p_customer_phone text,
  p_identification text,
  p_uppers integer,
  p_lowers integer,
  p_bedsheets integer,
  p_jackets integer,
  p_return_date timestamptz,
  p_notes text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  token_number text,
  total_clothes integer,
  total_amount integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shop public.shops%ROWTYPE;
  v_clothes integer;
  v_amount integer;
  v_seq integer;
  v_token text;
  v_inserted_id uuid;
BEGIN
  SELECT * INTO v_shop
  FROM public.shops s
  WHERE s.shop_code = lower(trim(p_shop_code))
    AND s.qr_enabled = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shop QR intake is unavailable or disabled';
  END IF;

  IF length(trim(coalesce(p_customer_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Customer name is required';
  END IF;

  v_clothes := greatest(0, p_uppers) + greatest(0, p_lowers) + greatest(0, p_bedsheets) + greatest(0, p_jackets);
  IF v_clothes <= 0 THEN
    RAISE EXCEPTION 'At least one garment is required';
  END IF;

  v_amount :=
    greatest(0, p_uppers) * coalesce((v_shop.prices->>'uppers')::integer, 10) +
    greatest(0, p_lowers) * coalesce((v_shop.prices->>'lowers')::integer, 10) +
    greatest(0, p_bedsheets) * coalesce((v_shop.prices->>'bedsheets')::integer, 20) +
    greatest(0, p_jackets) * coalesce((v_shop.prices->>'jackets')::integer, 20);

  SELECT count(*) + 1 INTO v_seq
  FROM public.dropoff_requests d
  WHERE d.shop_id = v_shop.id
    AND d.created_at::date = now()::date;

  v_token := '#' || lpad(v_seq::text, 2, '0');

  INSERT INTO public.dropoff_requests (
    shop_id, token_number, customer_name, customer_phone, identification,
    uppers_count, lowers_count, bedsheets_count, jackets_count,
    total_clothes, total_amount, return_date, notes, status
  )
  VALUES (
    v_shop.id, v_token, left(trim(p_customer_name), 255),
    nullif(left(trim(coalesce(p_customer_phone, '')), 30), ''),
    nullif(left(trim(coalesce(p_identification, '')), 255), ''),
    greatest(0, p_uppers), greatest(0, p_lowers), greatest(0, p_bedsheets), greatest(0, p_jackets),
    v_clothes, v_amount, coalesce(p_return_date, now() + interval '2 days'),
    nullif(left(trim(coalesce(p_notes, '')), 500), ''), 'pending'
  )
  RETURNING dropoff_requests.id INTO v_inserted_id;

  RETURN QUERY SELECT v_inserted_id, v_token, v_clothes, v_amount;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_qr_dropoff(text, text, text, text, integer, integer, integer, integer, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_qr_dropoff(text, text, text, text, integer, integer, integer, integer, timestamptz, text) TO anon, authenticated;

-- Enable realtime for incoming QR drop-offs
ALTER PUBLICATION supabase_realtime ADD TABLE public.dropoff_requests;
