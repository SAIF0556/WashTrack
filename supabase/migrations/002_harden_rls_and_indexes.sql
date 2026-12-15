-- Harden function search_path, RLS initplan performance, and FK indexes

ALTER FUNCTION public.set_updated_at() SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.is_shop_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_shop_owner(uuid) TO authenticated;

DROP POLICY IF EXISTS shops_owner_select ON public.shops;
DROP POLICY IF EXISTS shops_owner_insert ON public.shops;
DROP POLICY IF EXISTS shops_owner_update ON public.shops;
DROP POLICY IF EXISTS shops_owner_delete ON public.shops;

CREATE POLICY shops_owner_select ON public.shops
  FOR SELECT TO authenticated USING (owner_id = (select auth.uid()));
CREATE POLICY shops_owner_insert ON public.shops
  FOR INSERT TO authenticated WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY shops_owner_update ON public.shops
  FOR UPDATE TO authenticated USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY shops_owner_delete ON public.shops
  FOR DELETE TO authenticated USING (owner_id = (select auth.uid()));

CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON public.laundry_orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_hisab_customer_id ON public.hisab_payments (customer_id);
CREATE INDEX IF NOT EXISTS idx_hisab_order_id ON public.hisab_payments (order_id);
