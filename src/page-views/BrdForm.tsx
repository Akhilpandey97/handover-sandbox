import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "@/lib/router-compat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { CheckCircle2, Loader2, FileText, Send, ArrowRight, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

// DEBT: duplicated from MerchantPortal.tsx — extract to shared module
const BRAND = {
  primary: "#0074F8",
  primaryLight: "#3f7fb0",
  primarySoft: "#e8f1f7",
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

// Extract abbreviation from category like "Merchant Identifiers (MI)" → "MI"
const getAbbreviation = (category: string) => {
  const match = category.match(/\(([^)]+)\)/);
  if (match) return match[1];
  // fallback: first letters of each word
  return category
    .split(/[\s-]+/)
    .map((w) => w[0])
    .join("")
    .substring(0, 4)
    .toUpperCase();
};

// Group categories into broader groups by abbreviation prefix
const groupSections = (fields: FormField[]) => {
  const catOrder: string[] = [];
  const catFields: Record<string, FormField[]> = {};
  fields.forEach((f) => {
    const cat = f.category || "General";
    if (!catFields[cat]) {
      catFields[cat] = [];
      catOrder.push(cat);
    }
    catFields[cat].push(f);
  });

  // Group by abbreviation (e.g. all "FD" categories together)
  const broadGroups: {
    abbr: string;
    label: string;
    categories: { name: string; fields: FormField[] }[];
  }[] = [];
  const abbrMap: Record<string, (typeof broadGroups)[0]> = {};

  catOrder.forEach((cat) => {
    const abbr = getAbbreviation(cat);
    if (!abbrMap[abbr]) {
      // Get a clean label: text before the parenthesis or the abbreviation itself
      const labelMatch = cat.match(/^([^(]+)/);
      const label = labelMatch ? labelMatch[1].trim() : abbr;
      abbrMap[abbr] = { abbr, label, categories: [] };
      broadGroups.push(abbrMap[abbr]);
    }
    abbrMap[abbr].categories.push({ name: cat, fields: catFields[cat] });
  });

  return broadGroups;
};

const BrdForm = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionData | null>(null);
  const [form, setForm] = useState<FormInfo | null>(null);
  const [fields, setFields] = useState<FormField[]>([]);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [currentCatIdx, setCurrentCatIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [csvUrl, setCsvUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
      // Jump to the first category that still has an unanswered question
      const cats: string[] = [];
      (data.fields || []).forEach((f: FormField) => {
        const c = f.category || "General";
        if (!cats.includes(c)) cats.push(c);
      });
      const firstUnanswered = (data.fields || []).find(
        (f: FormField) => !data.responses?.[f.id],
      );
      if (firstUnanswered) {
        setCurrentCatIdx(Math.max(0, cats.indexOf(firstUnanswered.category || "General")));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load form");
    } finally {
      setLoading(false);
    }
  };

  const saveResponse = useCallback(
    async (fieldId: string, value: string) => {
      if (!value?.trim()) return;
      setSaving(true);
      try {
        const res = await fetch(`${API_URL}?token=${token}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: API_KEY },
          body: JSON.stringify({ responses: { [fieldId]: value } }),
        });
        const data = await res.json();
        if (data.csv_url) setCsvUrl(data.csv_url);
      } catch (e) {
        console.error("Auto-save failed:", e);
      } finally {
        setSaving(false);
      }
    },
    [token],
  );

  const broadGroups = groupSections(fields);
  const categories = broadGroups.flatMap((g) => g.categories.map((c) => ({ ...c, abbr: g.abbr })));
  const currentCat = categories[currentCatIdx];
  const currentAbbr = currentCat?.abbr || "";
  const isLastCategory = currentCatIdx === categories.length - 1;
  const isAnswered = (id: string) => !!responses[id]?.trim();
  const answeredCount = fields.filter((f) => isAnswered(f.id)).length;
  const progress = fields.length > 0 ? (answeredCount / fields.length) * 100 : 0;
  const canSubmit = fields.filter((f) => f.is_required).every((f) => isAnswered(f.id));
  const missingRequiredInCat = (currentCat?.fields || []).filter(
    (f) => f.is_required && !isAnswered(f.id),
  ).length;

  const scrollTop = () => window.scrollTo({ top: 0, behavior: "smooth" });
  const goToCategory = (idx: number) => {
    setCurrentCatIdx(idx);
    scrollTop();
  };

  const setValue = (fieldId: string, value: string) =>
    setResponses((prev) => ({ ...prev, [fieldId]: value }));

  const handleNext = () => {
    if (!isLastCategory) goToCategory(currentCatIdx + 1);
  };
  const handlePrev = () => {
    if (currentCatIdx > 0) goToCategory(currentCatIdx - 1);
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
      if (!res.ok) throw new Error(data.error || "Failed to submit");
      setCompleted(true);
      setCsvUrl(data.csv_url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  const getCatProgress = (cat: { fields: FormField[] }) => ({
    answered: cat.fields.filter((f) => isAnswered(f.id)).length,
    total: cat.fields.length,
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-4">
          <Loader2 className="h-10 w-10 animate-spin mx-auto" style={{ color: BRAND.primary }} />
          <p className="text-muted-foreground animate-pulse">Loading your BRD form...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full p-8 text-center">
          <div className="h-14 w-14 rounded-full bg-destructive-soft flex items-center justify-center mx-auto mb-4">
            <FileText className="h-7 w-7 text-destructive-strong" />
          </div>
          <h2 className="heading-section text-foreground mb-2">Unable to Load Form</h2>
          <p className="text-sm text-muted-foreground">{error}</p>
        </Card>
      </div>
    );
  }

  if (completed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-lg w-full p-10 text-center">
          <div className="h-16 w-16 rounded-full bg-success-soft flex items-center justify-center mx-auto mb-5">
            <CheckCircle2 className="h-8 w-8 text-success-strong" />
          </div>
          <h2 className="heading-page text-foreground mb-2">BRD Completed</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Thank you for completing the BRD for <strong>{session?.merchantName}</strong>. Your
            responses have been saved successfully.
          </p>
          {csvUrl && (
            <Button asChild style={{ background: BRAND.primary }}>
              <a href={csvUrl} target="_blank" rel="noopener noreferrer">
                Download Excel Report
              </a>
            </Button>
          )}
        </Card>
      </div>
    );
  }

  const renderField = (field: FormField) => {
    const value = responses[field.id] || "";

    if (field.field_type === "select" && field.options?.length > 0) {
      return (
        <Select
          value={value || undefined}
          onValueChange={(v) => {
            setValue(field.id, v);
            saveResponse(field.id, v);
          }}
        >
          <SelectTrigger className="max-w-md">
            <SelectValue placeholder="Select an option" />
          </SelectTrigger>
          <SelectContent>
            {field.options.map((opt) => (
              <SelectItem key={opt} value={opt}>
                {opt}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    if (field.field_type === "boolean") {
      return (
        <div className="flex gap-2">
          {["Yes", "No"].map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => {
                setValue(field.id, opt);
                saveResponse(field.id, opt);
              }}
              className={cn(
                "px-6 py-2 rounded-lg border text-sm font-medium transition-colors",
                value === opt
                  ? "text-white border-transparent"
                  : "bg-white text-foreground border-border hover:bg-muted",
              )}
              style={value === opt ? { background: BRAND.primary } : undefined}
            >
              {opt}
            </button>
          ))}
        </div>
      );
    }

    if (field.field_type === "textarea" || field.field_type === "long_text") {
      return (
        <Textarea
          value={value}
          onChange={(e) => setValue(field.id, e.target.value)}
          onBlur={(e) => saveResponse(field.id, e.target.value)}
          placeholder="Type your answer..."
          rows={4}
          className="resize-y text-sm"
        />
      );
    }

    const inputType =
      field.field_type === "number"
        ? "number"
        : field.field_type === "date"
          ? "date"
          : field.field_type === "url"
            ? "url"
            : "text";

    return (
      <Input
        type={inputType}
        value={value}
        onChange={(e) => setValue(field.id, e.target.value)}
        onBlur={(e) => saveResponse(field.id, e.target.value)}
        placeholder={
          inputType === "url"
            ? "https://..."
            : inputType === "number"
              ? "Enter a number..."
              : "Type your answer..."
        }
        className="max-w-md text-sm"
      />
    );
  };

  const saveIndicator = saving ? (
    <span className="flex items-center gap-1">
      <Loader2 className="h-3 w-3 animate-spin" /> Saving...
    </span>
  ) : (
    <span className="flex items-center gap-1">
      <CheckCircle2 className="h-3 w-3 text-success-strong" /> Auto-saved
    </span>
  );

  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      {/* Branded header */}
      <header
        className="px-4 lg:px-8 py-4 text-white flex-shrink-0"
        style={{ background: `linear-gradient(135deg, ${BRAND.primary}, ${BRAND.primaryLight})` }}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="heading-section text-white truncate">{form?.name || "BRD Form"}</h1>
            <p className="text-sm text-white/70 truncate">
              {session?.merchantName}
              {session?.mid ? ` • MID: ${session.mid}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-4 flex-shrink-0">
            <span className="hidden sm:block text-2xs text-white/80">{saveIndicator}</span>
            <div className="w-28 sm:w-56">
              <div className="flex justify-between text-2xs font-medium text-white/90 mb-1">
                <span>
                  {answeredCount}/{fields.length} answered
                </span>
                <span>{Math.round(progress)}%</span>
              </div>
              <Progress value={progress} className="h-1.5 bg-white/25" />
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 bg-white border-r border-border overflow-hidden flex-shrink-0">
          <nav className="flex-1 overflow-y-auto p-3 space-y-1 scrollbar-thin">
            {broadGroups.map((group) => {
              const groupCats = categories
                .map((c, i) => ({ c, i }))
                .filter(({ c }) => c.abbr === group.abbr);
              const total = groupCats.reduce((n, { c }) => n + c.fields.length, 0);
              const answered = groupCats.reduce((n, { c }) => n + getCatProgress(c).answered, 0);
              const isActive = currentAbbr === group.abbr;
              const isDone = total > 0 && answered === total;
              return (
                <div key={group.abbr}>
                  <button
                    onClick={() => goToCategory(groupCats[0].i)}
                    className={cn(
                      "w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between gap-2",
                      isActive
                        ? "bg-muted text-foreground font-semibold"
                        : "text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {isDone ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success-strong flex-shrink-0" />
                      ) : (
                        <span className="w-3.5 flex-shrink-0" />
                      )}
                      <span className="font-bold">{group.abbr}</span>
                      {group.categories.length === 1 && (
                        <span className="truncate text-xs font-normal">{group.label}</span>
                      )}
                    </span>
                    <span className="text-2xs flex-shrink-0">
                      {answered}/{total}
                    </span>
                  </button>
                  {isActive && group.categories.length > 1 && (
                    <div className="ml-5 mt-0.5 mb-1 space-y-0.5 border-l border-border pl-2">
                      {groupCats.map(({ c, i }) => {
                        const p = getCatProgress(c);
                        const subMatch = c.name.match(/-\s*(.+)/);
                        const subLabel = subMatch ? subMatch[1].trim() : c.name;
                        return (
                          <button
                            key={c.name}
                            onClick={() => goToCategory(i)}
                            className={cn(
                              "w-full flex items-center justify-between gap-2 text-left px-2 py-1.5 rounded text-xs transition-colors",
                              i === currentCatIdx
                                ? "bg-muted text-foreground font-medium"
                                : "text-muted-foreground hover:bg-muted/60",
                            )}
                          >
                            <span className="truncate">{subLabel}</span>
                            <span className="text-2xs flex-shrink-0">
                              {p.answered}/{p.total}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Main */}
        <main className="flex-1 min-w-0 overflow-y-auto">
          {/* Mobile category selector */}
          <div className="lg:hidden px-4 pt-4">
            <Select value={String(currentCatIdx)} onValueChange={(v) => goToCategory(Number(v))}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c, i) => {
                  const p = getCatProgress(c);
                  return (
                    <SelectItem key={c.name} value={String(i)}>
                      {c.name} ({p.answered}/{p.total})
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="px-4 lg:px-8 py-5 lg:py-7 space-y-5 max-w-4xl">
            <div>
              <h2 className="heading-page text-foreground">{currentCat?.name}</h2>
              <p className="text-sm text-muted-foreground">
                Section {currentCatIdx + 1} of {categories.length}
                {missingRequiredInCat > 0 && ` • ${missingRequiredInCat} required remaining`}
              </p>
            </div>

            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <h3 className="heading-card text-foreground">
                    {currentCat?.abbr} Questions
                  </h3>
                  {currentCat && (
                    <Badge variant="outline" className="text-2xs">
                      {getCatProgress(currentCat).answered}/{currentCat.fields.length} answered
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {currentCat?.fields.map((field) => (
                  <div key={field.id} className="space-y-2">
                    <label className="text-sm font-medium text-foreground block">
                      {field.question}
                      {field.is_required ? (
                        <span className="text-destructive-strong ml-1">*</span>
                      ) : (
                        <span className="text-2xs text-muted-foreground font-normal ml-2">
                          Optional
                        </span>
                      )}
                    </label>
                    {renderField(field)}
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Actions */}
            <Card>
              <CardContent className="py-3 flex items-center justify-between gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrev}
                  disabled={currentCatIdx === 0}
                >
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back
                </Button>
                <span className="text-2xs text-muted-foreground sm:hidden">{saveIndicator}</span>
                {isLastCategory ? (
                  <Button
                    size="sm"
                    onClick={handleSubmit}
                    disabled={submitting || !canSubmit}
                    style={{ background: BRAND.primary }}
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                    ) : (
                      <Send className="h-3.5 w-3.5 mr-1" />
                    )}
                    Submit BRD
                  </Button>
                ) : (
                  <Button size="sm" onClick={handleNext} style={{ background: BRAND.primary }}>
                    Next <ArrowRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                )}
              </CardContent>
            </Card>
            {isLastCategory && !canSubmit && (
              <p className="text-xs text-muted-foreground text-center">
                Complete all required questions (*) to submit.
              </p>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default BrdForm;
