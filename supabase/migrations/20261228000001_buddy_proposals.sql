-- Buddy proposals: proactive changes Buddy agents propose for review.
-- Each row is one proposed change (like a PR) that the user can approve or dismiss.

CREATE TABLE public.buddy_proposals (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    tenant_id uuid NOT NULL,
    project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
    -- Which buddy agent created this
    agent_name text NOT NULL DEFAULT 'buddy',
    -- Human-readable title, e.g. "Hand Northstar over to QA"
    title text NOT NULL,
    -- Short detail line
    detail text,
    -- The action name from buddy's action registry
    action_name text NOT NULL,
    -- Full action parameters (JSON) so we can execute on approval
    action_params jsonb NOT NULL DEFAULT '{}'::jsonb,
    -- Before/after snapshot for the review UI
    before_label text,
    after_label text,
    -- Checks: array of {name, status: "pass"|"fail"|"pending", detail?}
    checks jsonb NOT NULL DEFAULT '[]'::jsonb,
    -- open | approved | dismissed | executed | failed
    status text NOT NULL DEFAULT 'open',
    -- Who approved/dismissed
    resolved_by uuid,
    resolved_at timestamptz,
    -- Execution result
    execution_result jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_buddy_proposals_tenant ON public.buddy_proposals(tenant_id);
CREATE INDEX idx_buddy_proposals_status ON public.buddy_proposals(tenant_id, status);
CREATE INDEX idx_buddy_proposals_project ON public.buddy_proposals(project_id);

ALTER TABLE public.buddy_proposals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view proposals in their tenant"
    ON public.buddy_proposals FOR SELECT
    USING (tenant_id = (SELECT tenant_id FROM public.profiles WHERE id = auth.uid()));

CREATE POLICY "Users can update proposals in their tenant"
    ON public.buddy_proposals FOR UPDATE
    USING (tenant_id = (SELECT tenant_id FROM public.profiles WHERE id = auth.uid()));

CREATE POLICY "Service role can insert proposals"
    ON public.buddy_proposals FOR INSERT
    WITH CHECK (true);
