-- Run once in the production Supabase SQL Editor after migration 012 and deployment.
-- In Supabase Vault first create:
--   bhara_web_url: https://bhara-phi.vercel.app (no trailing slash)
--   bhara_cron_secret: the exact CRON_SECRET configured on Vercel
-- Do not paste real secrets into this repository.
begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
do $$
begin
  if not exists(select 1 from vault.decrypted_secrets where name='bhara_web_url' and decrypted_secret ~ '^https://[^/?#]+$')
    or not exists(select 1 from vault.decrypted_secrets where name='bhara_cron_secret' and length(decrypted_secret)>=16) then
    raise exception 'Add bhara_web_url and bhara_cron_secret to Supabase Vault first';
  end if;
end $$;
select cron.schedule('bhara-scheduled-emails','* * * * *',$job$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name='bhara_web_url') || '/api/cron/scheduled-emails',
    headers := jsonb_build_object('Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='bhara_cron_secret')),
    timeout_milliseconds := 60000
  );
$job$);
commit;
-- To stop the dispatcher: select cron.unschedule('bhara-scheduled-emails');
-- Cancelling a scheduled batch in the app stops only emails still pending.
