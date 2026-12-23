-- P1: lock the backend tables away from the public API keys.
-- Only the api edge function (connecting as the database owner, which bypasses RLS) reads and
-- writes them; it applies MedNexus's own access rules (backend/src/services/access.ts).
-- RLS on with no policies = the publishable/anon key and signed-in Supabase users see nothing.
-- down: alter table ... disable row level security; grant ... back to anon, authenticated.
do $$
declare t text;
begin
  foreach t in array array['User','FamilyLink','EmergencyContact','Medicine','DoseLog','Appointment',
    'ChatMessage','Report','ReportValue','HealthMetric','AiSuggestion','SosEvent','Notification',
    'ShareToken','DeviceToken','AuditLog','StoredFile','VoiceSession']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
