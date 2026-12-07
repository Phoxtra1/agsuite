DROP POLICY "Service role full access on email_verification_tokens" ON public.email_verification_tokens;

CREATE POLICY "Service role full access on email_verification_tokens"
  ON public.email_verification_tokens FOR ALL
  TO service_role
  USING ((select auth.role()) = 'service_role')
  WITH CHECK ((select auth.role()) = 'service_role');