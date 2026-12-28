import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "@/lib/router-compat";
import { CheckCircle2, Loader2, AlertTriangle, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

// DEBT: duplicated from MerchantPortal.tsx — extract to shared module
const BRAND = {
  primary: "#0074F8",
  primaryLight: "#3f7fb0",
  green: "#16a34a",
  accent: "#0074F8",
};

const API_URL = `/api/public/brd-form-api`;
const API_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

interface FormField {
  id: string;
  question: string;
  field_type: string;
  options: string[];
  is_required: boolean;
  category: string;
  sort_order: number;
}

interface SessionData {
  id: string;
  status: string;
  merchantName: string;
  mid: string;
  completed_at: string | null;
}

interface FormInfo {
  name: string;
  description: string;
}

const BrdForm = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionData | null>(null);
  const [form, setForm] = useState<FormInfo | null>(null);
  const [fields, setFields] = useState<FormField[]>([]);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [csvUrl, setCsvUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!token) {
      setError("No BRD token provided");
      setLoading(false);
      return;
    }
    fetchData();
  }, [token]);

  const fetchData = async () => {
    try {
      const res = await fetch(`${API_URL}?token=${token}`, {
        headers: { apikey: API_KEY },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to load form");
      }
      const data = await res.json();
      setSession(data.session);
      setForm(data.form);
      setFields(data.fields || []);
      setResponses(data.responses || {});
      setCsvUrl(data.session.csv_url || null);
      if (data.session.status === "completed") setCompleted(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load form");
    } finally {
      setLoading(false);
    }
  };

  const autoSave = useCallback(
    (fieldId: string, value: string) => {
      if (!token || !value?.trim()) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(async () => {
        setSaving(true);
        try {
          const res = await fetch(`${API_URL}?token=${token}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: API_KEY },
            body: JSON.stringify({ responses: { [fieldId]: value } }),
          });
          const data = await res.json();
          if (data.csv_url) setCsvUrl(data.csv_url);
        } catch {}
        setSaving(false);
      }, 1500);
    },
    [token],
  );

  const handleChange = (fieldId: string, value: string) => {
    setResponses((prev) => ({ ...prev, [fieldId]: value }));
    autoSave(fieldId, value);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}?token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: API_KEY },
        body: JSON.stringify({ responses, complete: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Submission failed");
      setCompleted(true);
      setCsvUrl(data.csv_url);
    } catch (e: any) {
      setError(e.message || "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  const answeredCount = Object.keys(responses).filter((k) => responses[k]?.trim()).length;
  const progress = fields.length > 0 ? Math.round((answeredCount / fields.length) * 100) : 0;
  const canSubmit = fields.filter((f) => f.is_required).every((f) => responses[f.id]?.trim());

  const categories: { name: string; fields: FormField[] }[] = [];
  const catMap: Record<string, FormField[]> = {};
  fields.forEach((f) => {
    const cat = f.category || "General";
    if (!catMap[cat]) {
      catMap[cat] = [];
      categories.push({ name: cat, fields: catMap[cat] });
    }
    catMap[cat].push(f);
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: BRAND.primary }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="border border-destructive/30 bg-destructive-soft rounded-xl p-6 text-center max-w-md">
          <AlertTriangle className="w-8 h-8 text-destructive-strong mx-auto mb-2" />
          <p className="text-sm font-medium text-destructive-strong">{error}</p>
          <button
            onClick={fetchData}
            className="mt-3 text-xs font-bold text-white px-4 py-1.5 rounded"
            style={{ background: BRAND.primary }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (completed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-6 py-10">
        <div className="max-w-2xl mx-auto text-center">
          <CheckCircle2 className="w-12 h-12 mx-auto mb-4" style={{ color: BRAND.green }} />
          <h1 className="text-xl font-bold text-foreground mb-2">BRD Submitted</h1>
          <p className="text-sm text-muted-foreground">
            Thank you! Your Business Requirements Document has been submitted.
            Your onboarding team will review it and get back to you.
          </p>
          {csvUrl && (
            <a
              href={csvUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white"
              style={{ background: BRAND.primary }}
            >
              <FileText className="w-4 h-4" />
              Download Excel Report
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header
        className="px-6 lg:px-8 py-5 text-white sticky top-0 z-10"
        style={{ background: `linear-gradient(135deg, ${BRAND.primary}, ${BRAND.primaryLight})` }}
      >
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-white truncate">
              {form?.name || "BRD Form"}
            </h1>
            <p className="text-sm text-white/70 truncate">
              {session?.merchantName}
              {session?.mid ? ` • MID: ${session.mid}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-4 flex-shrink-0">
            <span className="hidden sm:block text-xs text-white/80">
              {saving ? "Saving…" : "Auto-saved"}
            </span>
            <button
              onClick={handleSubmit}
              disabled={submitting || !canSubmit}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50 transition-opacity"
              style={{ background: "rgba(255,255,255,0.2)" }}
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {submitting ? "Submitting…" : "Submit BRD"}
            </button>
          </div>
        </div>
        <div className="max-w-4xl mx-auto mt-3">
          <div className="flex justify-between text-xs text-white/80 mb-1">
            <span>{answeredCount}/{fields.length} answered</span>
            <span>{progress}% complete</span>
          </div>
          <div className="w-full h-2 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${progress}%`,
                background: progress === 100 ? BRAND.green : "rgba(255,255,255,0.8)",
              }}
            />
          </div>
        </div>
      </header>

      {/* Spreadsheet-style form */}
      <div className="px-4 lg:px-8 py-7 space-y-6 max-w-4xl mx-auto">
        {categories.map((cat) => (
          <div key={cat.name}>
            <div className="border border-border rounded-t-lg overflow-hidden">
              <div className="bg-muted/60 px-4 py-2.5 border-b border-border">
                <h2 className="text-sm font-bold text-foreground">{cat.name}</h2>
              </div>
              <table className="w-full text-sm border-collapse">
                <colgroup>
                  <col style={{ width: "40%" }} />
                  <col style={{ width: "60%" }} />
                </colgroup>
                <tbody>
                  {cat.fields.map((field, idx) => {
                    const value = responses[field.id] || "";
                    return (
                      <tr
                        key={field.id}
                        className={
                          idx < cat.fields.length - 1
                            ? "border-b border-border"
                            : ""
                        }
                      >
                        <td className="px-4 py-2.5 align-top bg-muted/20 border-r border-border font-medium text-foreground">
                          {field.question}
                          {field.is_required && (
                            <span className="text-destructive ml-1">*</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 align-middle">
                          {(field.field_type === "text" ||
                            field.field_type === "url" ||
                            field.field_type === "number" ||
                            field.field_type === "date") && (
                            <input
                              type={
                                field.field_type === "url"
                                  ? "url"
                                  : field.field_type === "number"
                                    ? "number"
                                    : field.field_type === "date"
                                      ? "date"
                                      : "text"
                              }
                              value={value}
                              onChange={(e) =>
                                handleChange(field.id, e.target.value)
                              }
                              placeholder={
                                field.field_type === "url" ? "https://…" : ""
                              }
                              className="w-full text-sm px-2 py-1.5 bg-transparent border-0 focus:outline-none focus:bg-primary/5 rounded"
                            />
                          )}
                          {(field.field_type === "textarea" ||
                            field.field_type === "long_text") && (
                            <textarea
                              value={value}
                              onChange={(e) =>
                                handleChange(field.id, e.target.value)
                              }
                              rows={2}
                              className="w-full text-sm px-2 py-1.5 bg-transparent border-0 focus:outline-none focus:bg-primary/5 rounded resize-y"
                            />
                          )}
                          {field.field_type === "select" && (
                            <select
                              value={value}
                              onChange={(e) =>
                                handleChange(field.id, e.target.value)
                              }
                              className="w-full text-sm px-2 py-1.5 bg-transparent border-0 focus:outline-none focus:bg-primary/5 rounded"
                            >
                              <option value="">—</option>
                              {(field.options || []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          )}
                          {field.field_type === "boolean" && (
                            <div className="flex gap-2 py-0.5">
                              {["Yes", "No"].map((opt) => (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    handleChange(field.id, opt)
                                  }
                                  className={cn(
                                    "px-3 py-1 rounded text-xs font-medium border transition-colors",
                                    value === opt
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "border-border text-muted-foreground hover:bg-muted",
                                  )}
                                >
                                  {opt}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}

        {fields.length > 0 && (
          <div className="flex justify-end pb-6">
            <button
              onClick={handleSubmit}
              disabled={submitting || !canSubmit}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50 transition-opacity"
              style={{ background: BRAND.primary }}
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {submitting ? "Submitting…" : "Submit BRD"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default BrdForm;
