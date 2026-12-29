-- Retire buddy_proposals: create a view over chat_messages for proposal reads,
-- an RPC for atomic status updates, and backfill existing data.
-- Idempotent: safe to re-run if partially applied.

-- 1. GIN index for fast proposal queries on chat_messages
CREATE INDEX IF NOT EXISTS idx_chat_messages_proposals
    ON public.chat_messages USING gin (metadata)
    WHERE (metadata @> '{"proposal": true}');

-- 2. RLS policies so browser clients can read/update proposals by tenant
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'chat_messages'
          AND policyname = 'Users can view proposals in their tenant'
    ) THEN
        CREATE POLICY "Users can view proposals in their tenant"
            ON public.chat_messages FOR SELECT
            USING (
                metadata @> '{"proposal": true}'
                AND tenant_id = (SELECT tenant_id FROM public.profiles WHERE id = auth.uid())
            );
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'chat_messages'
          AND policyname = 'Users can update proposals in their tenant'
    ) THEN
        CREATE POLICY "Users can update proposals in their tenant"
            ON public.chat_messages FOR UPDATE
            USING (
                metadata @> '{"proposal": true}'
                AND tenant_id = (SELECT tenant_id FROM public.profiles WHERE id = auth.uid())
            )
            WITH CHECK (
                metadata @> '{"proposal": true}'
                AND tenant_id = (SELECT tenant_id FROM public.profiles WHERE id = auth.uid())
            );
    END IF;
END $$;

-- 3. View: presents proposal chat_messages rows with typed columns
CREATE OR REPLACE VIEW public.proposals_v AS
SELECT
    id,
    tenant_id,
    (metadata->>'project_id')::uuid AS project_id,
    metadata->>'agent'              AS agent_name,
    metadata->>'title'              AS title,
    metadata->>'detail'             AS detail,
    metadata->>'action_name'        AS action_name,
    metadata->'action_params'       AS action_params,
    metadata->>'before_label'       AS before_label,
    metadata->>'after_label'        AS after_label,
    metadata->'checks'              AS checks,
    COALESCE(metadata->>'status', 'open') AS status,
    metadata->>'resolved_by'        AS resolved_by,
    (metadata->>'resolved_at')::timestamptz AS resolved_at,
    metadata->'execution_result'    AS execution_result,
    created_at,
    created_at                      AS updated_at
FROM public.chat_messages
WHERE metadata @> '{"proposal": true}';

-- 4. RPC to resolve a proposal (approve/dismiss) — merges into metadata atomically
CREATE OR REPLACE FUNCTION public.resolve_proposal(
    p_id uuid,
    p_status text,
    p_resolved_by text DEFAULT NULL,
    p_execution_result jsonb DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
    v_tenant_id uuid;
BEGIN
    SELECT tenant_id INTO v_tenant_id
    FROM public.chat_messages
    WHERE id = p_id AND metadata @> '{"proposal": true}';

    IF v_tenant_id IS NULL THEN
        RAISE EXCEPTION 'Proposal not found';
    END IF;

    -- Tenant guard (skip when called from service role / no auth context)
    IF current_setting('request.jwt.claims', true) IS NOT NULL
       AND current_setting('request.jwt.claims', true) != '' THEN
        IF v_tenant_id != (SELECT tenant_id FROM public.profiles WHERE id = auth.uid()) THEN
            RAISE EXCEPTION 'Access denied';
        END IF;
    END IF;

    UPDATE public.chat_messages
    SET metadata = metadata
        || jsonb_build_object('status', p_status, 'resolved_at', now()::text)
        || CASE WHEN p_resolved_by IS NOT NULL
            THEN jsonb_build_object('resolved_by', p_resolved_by)
            ELSE '{}'::jsonb END
        || CASE WHEN p_execution_result IS NOT NULL
            THEN jsonb_build_object('execution_result', p_execution_result)
            ELSE '{}'::jsonb END
    WHERE id = p_id
      AND metadata @> '{"proposal": true}';
END;
$$;

-- 5. RPC to bulk-resolve proposals matching a project+action (for auto-resolve)
--    Pass NULL for p_action_name or p_project_id to match all.
CREATE OR REPLACE FUNCTION public.resolve_proposals_by_action(
    p_tenant_id uuid,
    p_action_name text DEFAULT NULL,
    p_project_id text DEFAULT NULL,
    p_status text DEFAULT 'applied'
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
    UPDATE public.chat_messages
    SET metadata = metadata || jsonb_build_object('status', p_status, 'resolved_at', now()::text)
    WHERE tenant_id = p_tenant_id
      AND metadata @> '{"proposal": true}'
      AND metadata->>'status' = 'open'
      AND (p_action_name IS NULL OR metadata->>'action_name' = p_action_name)
      AND (p_project_id IS NULL OR metadata->>'project_id' = p_project_id);
END;
$$;

-- 6. Backfill: copy buddy_proposals into chat_messages (clean slate for proposals)
--    Remove any old incomplete mirrors first, then insert fresh from buddy_proposals.
DELETE FROM public.chat_messages WHERE metadata @> '{"proposal": true}';

INSERT INTO public.chat_messages (user_id, conversation_id, role, content, tenant_id, metadata, created_at)
SELECT
    '00000000-0000-0000-0000-000000000000'::uuid,
    gen_random_uuid(),
    'assistant',
    '**' || bp.title || '**' || E'\n' || COALESCE(bp.detail, '') ||
        E'\n\nAction: ' || bp.action_name || ' on project ' || COALESCE(bp.project_id::text, 'n/a') ||
        E'\nBefore: ' || COALESCE(bp.before_label, '—') || ' → After: ' || COALESCE(bp.after_label, '—'),
    bp.tenant_id,
    jsonb_build_object(
        'agent', bp.agent_name,
        'headless', true,
        'proposal', true,
        'status', bp.status,
        'title', bp.title,
        'detail', bp.detail,
        'action_name', bp.action_name,
        'action_params', bp.action_params,
        'project_id', bp.project_id::text,
        'before_label', bp.before_label,
        'after_label', bp.after_label,
        'checks', bp.checks,
        'resolved_by', bp.resolved_by::text,
        'resolved_at', bp.resolved_at::text,
        'execution_result', bp.execution_result
    ),
    bp.created_at
FROM public.buddy_proposals bp;
