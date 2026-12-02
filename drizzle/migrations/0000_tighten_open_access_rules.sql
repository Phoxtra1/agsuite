DROP POLICY IF EXISTS "Authenticated users can read all tickets" ON public.support_tickets;
CREATE POLICY "Users read their own tickets" ON public.support_tickets FOR SELECT TO authenticated
USING ((select auth.uid()) = user_id OR (select auth.uid()) = sender_user_id);

DROP POLICY IF EXISTS "Authenticated can read ticket attachments" ON public.ticket_attachments;
CREATE POLICY "Users read attachments of their tickets" ON public.ticket_attachments FOR SELECT TO authenticated
USING (uploaded_by = (select auth.uid()) OR ticket_id IN (SELECT id FROM public.support_tickets WHERE user_id = (select auth.uid()) OR sender_user_id = (select auth.uid())));

DROP POLICY IF EXISTS "Authenticated can read ticket audit" ON public.ticket_audit_log;
CREATE POLICY "Users read audit of their tickets" ON public.ticket_audit_log FOR SELECT TO authenticated
USING (ticket_id IN (SELECT id FROM public.support_tickets WHERE user_id = (select auth.uid()) OR sender_user_id = (select auth.uid())));

DROP POLICY IF EXISTS "Authenticated users can read all inbound messages" ON public.inbound_messages;
DROP POLICY IF EXISTS "Authenticated users can update inbound messages" ON public.inbound_messages;
DROP POLICY IF EXISTS "Authenticated users can delete inbound messages" ON public.inbound_messages;
CREATE POLICY "Users read their own messages" ON public.inbound_messages FOR SELECT TO authenticated
USING ((select auth.uid()) IN (user_id, target_user_id, sender_user_id));
CREATE POLICY "Users update their own messages" ON public.inbound_messages FOR UPDATE TO authenticated
USING ((select auth.uid()) IN (user_id, target_user_id)) WITH CHECK ((select auth.uid()) IN (user_id, target_user_id));
CREATE POLICY "Users delete their own messages" ON public.inbound_messages FOR DELETE TO authenticated
USING ((select auth.uid()) IN (user_id, target_user_id));

DROP POLICY IF EXISTS "Authenticated users can read all coms logs" ON public.coms_logs;
CREATE POLICY "Users read their own coms logs" ON public.coms_logs FOR SELECT TO authenticated
USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Anon can insert events" ON public.acs_events;
DROP POLICY IF EXISTS "Anon can read events" ON public.acs_events;
DROP POLICY IF EXISTS "Authenticated users can view all ACS events" ON public.acs_events;
CREATE POLICY "Users view their own ACS events" ON public.acs_events FOR SELECT TO authenticated
USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Anon can insert sync logs" ON public.acs_sync_logs;
DROP POLICY IF EXISTS "Anon can read sync logs" ON public.acs_sync_logs;
DROP POLICY IF EXISTS "Anon can update sync logs" ON public.acs_sync_logs;
DROP POLICY IF EXISTS "Authenticated users can view all ACS sync logs" ON public.acs_sync_logs;
CREATE POLICY "Users view their own sync logs" ON public.acs_sync_logs FOR SELECT TO authenticated
USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Authenticated can read processing logs" ON public.acs_processing_logs;
DROP POLICY IF EXISTS "Authenticated can read transformation audit" ON public.acs_transformation_audit;
DROP POLICY IF EXISTS "Authenticated can read raw data" ON public.acs_raw_data;
DROP POLICY IF EXISTS "Authenticated can read intelligence outputs" ON public.acs_intelligence_outputs;

DROP POLICY IF EXISTS "Auth users upload workspace images" ON storage.objects;
DROP POLICY IF EXISTS "Auth users read workspace images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can upload ticket attachment files" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can read ticket attachment files" ON storage.objects;
CREATE POLICY "Owners upload workspace images" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'workspace-images' AND owner = (select auth.uid()));
CREATE POLICY "Owners read workspace images" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'workspace-images' AND owner = (select auth.uid()));
CREATE POLICY "Owners upload ticket attachment files" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'ticket-attachments' AND owner = (select auth.uid()));
CREATE POLICY "Owners read ticket attachment files" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'ticket-attachments' AND owner = (select auth.uid()));