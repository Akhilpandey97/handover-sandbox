-- Add is_client_visible flag to checklist_meetings so admins can control
-- which meetings appear on the customer portal.
ALTER TABLE checklist_meetings
  ADD COLUMN IF NOT EXISTS is_client_visible boolean DEFAULT false;

-- Index for portal queries that filter on project + visibility
CREATE INDEX IF NOT EXISTS idx_meetings_project_visible
  ON checklist_meetings (project_id, is_client_visible)
  WHERE is_client_visible = true;
