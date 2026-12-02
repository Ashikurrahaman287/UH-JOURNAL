ALTER TABLE public.admin_auth_challenges
  ALTER COLUMN encrypted_session DROP NOT NULL;

ALTER TABLE public.admin_auth_challenges
  ADD CONSTRAINT admin_auth_challenges_authorized_email_check
  CHECK (lower(email) IN ('ashik@undergraduatehub.com', 'jannat@undergraduatehub.com'));
