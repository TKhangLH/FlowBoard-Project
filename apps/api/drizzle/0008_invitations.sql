-- PBI-045 additive migration. Apply only after the existing membership/auth schema.
-- Run as one transaction by the reviewed deployment runner; never use db:push.
CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  board_id uuid CONSTRAINT invitations_board_id_boards_id_fk REFERENCES boards(id) ON DELETE CASCADE,
  workspace_id uuid CONSTRAINT invitations_workspace_id_workspaces_id_fk REFERENCES workspaces(id) ON DELETE CASCADE,
  invitee_email_normalized text,
  invited_role text NOT NULL,
  token_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL CONSTRAINT invitations_created_by_users_id_fk REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz, revoked_at timestamptz,
  CONSTRAINT invitations_scope_valid CHECK ((board_id IS NOT NULL) <> (workspace_id IS NOT NULL)),
  CONSTRAINT invitations_kind_valid CHECK (
    (kind='email' AND invitee_email_normalized IS NOT NULL AND length(invitee_email_normalized) BETWEEN 3 AND 254
      AND invitee_email_normalized=lower(btrim(invitee_email_normalized))) OR (kind='link' AND invitee_email_normalized IS NULL)),
  CONSTRAINT invitations_role_valid CHECK ((board_id IS NOT NULL AND invited_role IN ('Member','Observer')) OR (workspace_id IS NOT NULL AND invited_role='MEMBER')),
  CONSTRAINT invitations_token_hash_valid CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT invitations_expiry_valid CHECK (expires_at > created_at),
  CONSTRAINT invitations_state_valid CHECK (
    (status='pending' AND accepted_at IS NULL AND revoked_at IS NULL) OR
    (status='accepted' AND kind='email' AND accepted_at IS NOT NULL AND revoked_at IS NULL) OR
    (status='revoked' AND revoked_at IS NOT NULL AND accepted_at IS NULL))
);
CREATE UNIQUE INDEX invitations_token_hash_unique ON invitations(token_hash);
CREATE UNIQUE INDEX invitations_board_pending_email_unique ON invitations(board_id,invitee_email_normalized) WHERE status='pending' AND kind='email';
CREATE UNIQUE INDEX invitations_workspace_pending_email_unique ON invitations(workspace_id,invitee_email_normalized) WHERE status='pending' AND kind='email';
CREATE INDEX invitations_board_pending_idx ON invitations(board_id,status,created_at);
CREATE INDEX invitations_workspace_pending_idx ON invitations(workspace_id,status,created_at);
CREATE TABLE invitation_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id uuid NOT NULL CONSTRAINT invitation_acceptances_invitation_id_invitations_id_fk REFERENCES invitations(id) ON DELETE CASCADE,
  accepted_by_user_id uuid NOT NULL CONSTRAINT invitation_acceptances_accepted_by_user_id_users_id_fk REFERENCES users(id) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invitation_acceptances_user_unique ON invitation_acceptances(invitation_id,accepted_by_user_id);
