-- Local scratch database only. There is no arbitrary network transport here.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA private;
CREATE SCHEMA vault;
CREATE SCHEMA net;
CREATE SCHEMA rehearsal;

-- Stand-in for Vault delivery; each new cluster receives four ephemeral random values.
CREATE TABLE vault.decrypted_secrets (name text PRIMARY KEY, decrypted_secret text NOT NULL);
REVOKE ALL ON SCHEMA private, vault, net, rehearsal FROM PUBLIC;
CREATE TABLE rehearsal.job (
  kind text PRIMARY KEY CHECK (kind IN ('eod','monthly','rcm','payroll')),
  schedule text NOT NULL, command text NOT NULL, active boolean NOT NULL DEFAULT false
);
CREATE TABLE rehearsal.queue (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cancelled boolean NOT NULL DEFAULT false,
  kind text NOT NULL REFERENCES rehearsal.job(kind), scheduled_at timestamptz NOT NULL,
  bearer text, acknowledged boolean NOT NULL DEFAULT false,
  UNIQUE (kind, scheduled_at)
);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb)
RETURNS bigint LANGUAGE plpgsql AS $function$
DECLARE
  target_kind text := current_setting('rehearsal.kind');
  stamp timestamptz := current_setting('rehearsal.scheduled_at')::timestamptz;
  ticket bigint;
BEGIN
  IF url IS DISTINCT FROM current_setting('rehearsal.origin') || '/notice/' || target_kind OR
     body IS DISTINCT FROM '{}'::jsonb OR
     (headers - 'Content-Type' - 'Authorization') <> '{}'::jsonb OR
     headers->>'Content-Type' IS DISTINCT FROM 'application/json' OR
     COALESCE(headers->>'Authorization','') !~ '^Bearer [a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'unexpected local canary envelope';
  END IF;
  INSERT INTO rehearsal.queue(kind, scheduled_at, bearer) VALUES(target_kind, stamp, headers->>'Authorization')
    ON CONFLICT (kind, scheduled_at) DO NOTHING RETURNING id INTO ticket;
  RETURN ticket;
END;
$function$;
REVOKE ALL ON FUNCTION net.http_post(text,jsonb,jsonb) FROM PUBLIC;

-- Receiver-side idempotency boundary. A fresh HTTP transport may only acknowledge an accepted occurrence.
CREATE TABLE rehearsal.receiver_receipt (
  kind text NOT NULL REFERENCES rehearsal.job(kind),
  scheduled_at timestamptz NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  PRIMARY KEY (kind, scheduled_at)
);
