export interface PortalUpload {
  id: string;
  upload_type: string;
  file_name: string;
  file_url: string;
  uploaded_by: string;
  created_at: string;
}

export interface MerchantNote {
  text: string;
  timestamp: string;
}

export interface PortalFaq {
  id?: string;
  question: string;
  answer: string;
  updatedAt?: string;
}

export interface PortalData {
  project: {
    id: string;
    merchant_name: string;
    mid: string;
    platform: string;
    category: string;
    integration_type: string;
    current_stage: string;
    project_state: string;
    go_live_percent: number;
    current_responsibility: string;
    kick_off_date: string | null;
    expected_go_live_date: string | null;
    go_live_date: string | null;
    brand_url: string | null;
    brd_link: string | null;
    sow_link: string | null;
    jira_link: string | null;
    mint_checklist_link: string | null;
    integration_checklist_link: string | null;
    contact_email: string | null;
    arr: number | null;
    config_id: string | null;
    faq_help: PortalFaq[];
    payment_simulator_link: string | null;
  };
  owner: { name: string; email: string; team: string } | null;
  checklist_progress: { completed: number; total: number; percent: number };
  checklist: {
    title: string;
    completed: boolean;
    completed_at: string | null;
    stage: string;
    owner_team: string;
    due_date: string | null;
    start_date: string | null;
    current_responsibility: string | null;
  }[];
  custom_fields: { key: string; label: string; type: string; value: string | null }[];
  recent_activity: {
    description: string;
    category: string;
    action_type?: string;
    created_at: string;
    user_name: string;
    metadata?: Record<string, unknown>;
  }[];
  branding: Record<string, string>;
  labels?: Record<string, string>;
  credentials: {
    sandbox: {
      mid?: string;
      app_id?: string;
      app_secret?: string;
      base_url?: string;
      config_id?: string;
    };
    production: {
      mid?: string;
      app_id?: string;
      app_secret?: string;
      base_url?: string;
      config_id?: string;
    };
  } | null;
  uploads: PortalUpload[];
  brd_configured?: boolean;
  brd_progress?: { answered: number; total: number; percent: number; status: string | null };
  tasks: {
    id: string;
    title: string;
    description: string | null;
    status: string;
    due_date: string | null;
    checklist_item_id: string;
    assigned_to_ext: string | null;
  }[];
  task_comments: {
    id: string;
    checklist_task_id: string;
    user_name: string;
    user_id: string | null;
    comment: string;
    created_at: string;
  }[];
  chat_messages: {
    id: string;
    author_name: string;
    author_type: string;
    content: string;
    created_at: string;
  }[];
  meetings?: {
    id: string;
    title: string;
    agenda: string | null;
    provider: string | null;
    join_url: string | null;
    scheduled_at: string;
    duration_minutes: number | null;
    attendees: { name?: string; email?: string }[] | null;
    status: string;
    created_at: string;
  }[];
}

export type NavPage =
  | "home"
  | "integration"
  | "tasks"
  | "chat"
  | "documents"
  | "sow"
  | "meetings"
  | "faq"
  | "brd";
