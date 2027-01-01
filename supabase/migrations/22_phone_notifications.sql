-- 22: Phone notifications (web push) that arrive even when the website is closed.
-- * push_subscriptions: one row per phone/browser where a signed-in user tapped "Allow".
-- * Users only add or remove their own phone, through the two functions below.
-- * The API (service role) reads the list and sends; notices.pushed_at stops a notice
--   from being sent twice.
-- Safe to re-run. Requires 01-21.

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%' AND char_length(endpoint) <= 2000),
  p256dh TEXT NOT NULL CHECK (char_length(p256dh) BETWEEN 20 AND 200),
  auth TEXT NOT NULL CHECK (char_length(auth) BETWEEN 10 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON public.push_subscriptions (user_id, updated_at DESC);

-- Nobody reads this table from the website.
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions FROM anon, authenticated;
GRANT SELECT, DELETE ON public.push_subscriptions TO service_role;

-- Saves this phone for the signed-in user. A shared phone moves to whoever signed in last.
CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT)
RETURNS VOID AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, updated_at = NOW();
  -- Keep each user's 10 most recent phones/browsers.
  DELETE FROM public.push_subscriptions WHERE id IN (
    SELECT s.id FROM public.push_subscriptions s
    WHERE s.user_id = auth.uid() ORDER BY s.updated_at DESC OFFSET 10
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Removes this phone (notifications turned off, or signing out).
CREATE OR REPLACE FUNCTION public.delete_push_subscription(p_endpoint TEXT)
RETURNS VOID AS $$
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint AND user_id = auth.uid();
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_push_subscription(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_push_subscription(TEXT) TO authenticated;

-- When the notice was sent to phones (empty = not sent).
ALTER TABLE public.notices ADD COLUMN IF NOT EXISTS pushed_at TIMESTAMPTZ;
GRANT SELECT, UPDATE ON public.notices TO service_role;

NOTIFY pgrst, 'reload schema';
