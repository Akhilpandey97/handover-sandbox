import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invokeApi } from "@/lib/api-invoke";
import { useAuth } from "@/contexts/AuthContext";
import { SYSTEM_TEAMS } from "@/hooks/useTeams";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useStartTenantAccess, type SupportAccessRole } from "@/hooks/useTenantAccess";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import {
  Building2,
  Plus,
  Users,
  Edit2,
  UserPlus,
  Loader2,
  FolderKanban,
  ShieldCheck,
  KeyRound,
  Settings2,
  Bot,
  Globe,
  Zap,
} from "lucide-react";

interface EnabledProducts {
  buddy: boolean;
  customer_portal: boolean;
}

const AI_MODELS = [
  { id: "", label: "Default (Sonnet 5.5)", description: "Best quality" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", description: "Flagship — best judgement" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", description: "Balanced — 5x cheaper" },
  { id: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5", description: "Fast — 20x cheaper" },
];

interface Tenant {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  is_active: boolean;
  ai_monthly_limit: number | null;
  ai_model: string | null;
  enabled_products: EnabledProducts | null;
  created_at: string;
  updated_at: string;
}

interface AiUsageRow {
  tenant_id: string;
  month: string;
  input_tokens: number;
  output_tokens: number;
  request_count: number;
}

interface TenantStats {
  tenant_id: string;
  user_count: number;
  project_count: number;
}

interface TenantUser {
  id: string;
  name: string;
  email: string;
  team: string;
  last_login: string | null;
  created_at: string | null;
}

export const TenantManagement = () => {
  const [accessTarget, setAccessTarget] = useState<Tenant | null>(null);
  const [accessDays, setAccessDays] = useState("7");
  const [accessReason, setAccessReason] = useState("");
  const [accessGrantee, setAccessGrantee] = useState("self");
  const [accessRole, setAccessRole] = useState<SupportAccessRole>("manager");
  const [staff, setStaff] = useState<Array<{ id: string; name: string }>>([]);
  const startAccess = useStartTenantAccess();
  const { currentUser } = useAuth();
  const homeTenantId = currentUser?.homeTenantId ?? null;

  // Who the access can be given to. Setup work is usually done by someone other
  // than whoever grants it — but always someone on your own team, never a
  // member of another customer. The database enforces the same rule.
  useEffect(() => {
    if (!homeTenantId) return;
    let cancelled = false;
    supabase
      .from("profiles")
      .select("id, name")
      .eq("tenant_id", homeTenantId)
      .order("name")
      .then(({ data }) => {
        if (!cancelled) {
          setStaff(
            ((data || []) as Array<{ id: string; name: string }>).filter(
              (u) => u.id !== currentUser?.id,
            ),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [homeTenantId, currentUser?.id]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantStats, setTenantStats] = useState<Map<string, TenantStats>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isManagerDialogOpen, setIsManagerDialogOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<Tenant | null>(null);
  const [selectedTenantForManager, setSelectedTenantForManager] = useState<string>("");
  const [usersTenant, setUsersTenant] = useState<Tenant | null>(null);
  const [tenantUsers, setTenantUsers] = useState<TenantUser[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [passwordUser, setPasswordUser] = useState<TenantUser | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [isSettingPassword, setIsSettingPassword] = useState(false);

  // Config dialog state
  const [configTenant, setConfigTenant] = useState<Tenant | null>(null);
  const [configProducts, setConfigProducts] = useState<EnabledProducts>({ buddy: true, customer_portal: true });
  const [configAiLimit, setConfigAiLimit] = useState<string>("");
  const [configModel, setConfigModel] = useState<string>("");
  const [aiUsage, setAiUsage] = useState<AiUsageRow | null>(null);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  // Form state
  const [tenantName, setTenantName] = useState("");
  const [tenantSlug, setTenantSlug] = useState("");
  const [tenantLogoUrl, setTenantLogoUrl] = useState("");

  // Manager form
  const [managerEmail, setManagerEmail] = useState("");
  const [managerPassword, setManagerPassword] = useState("");
  const [managerName, setManagerName] = useState("");
  const [isCreatingManager, setIsCreatingManager] = useState(false);

  const fetchTenants = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from("tenants")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      setTenants((data || []) as unknown as Tenant[]);

      // Counts across every workspace come from one server-side function: the
      // database keeps a super admin's direct reads inside the current workspace.
      const statsMap = new Map<string, TenantStats>();
      const { data: stats, error: statsError } = await (supabase as any).rpc("tenant_stats");
      if (!statsError) {
        for (const s of (stats || []) as Array<{
          tenant_id: string;
          user_count: number;
          project_count: number;
        }>) {
          statsMap.set(s.tenant_id, {
            tenant_id: s.tenant_id,
            user_count: Number(s.user_count) || 0,
            project_count: Number(s.project_count) || 0,
          });
        }
      } else {
        // Database without tenant_stats() yet: count per tenant as before.
        for (const tenant of data || []) {
          const { count: userCount } = await supabase
            .from("profiles")
            .select("*", { count: "exact", head: true })
            .eq("tenant_id", tenant.id);
          const { count: projectCount } = await supabase
            .from("projects")
            .select("*", { count: "exact", head: true })
            .eq("tenant_id", tenant.id);
          statsMap.set(tenant.id, {
            tenant_id: tenant.id,
            user_count: userCount || 0,
            project_count: projectCount || 0,
          });
        }
      }
      setTenantStats(statsMap);
    } catch (error) {
      console.error("Error fetching tenants:", error);
      toast.error("Failed to load tenants");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTenants();
  }, []);

  const openUsersDialog = async (tenant: Tenant) => {
    setUsersTenant(tenant);
    setIsLoadingUsers(true);
    setTenantUsers([]);
    try {
      const { data, error } = await (supabase as any).rpc("tenant_users", {
        _tenant_id: tenant.id,
      });
      if (error) throw error;
      setTenantUsers((data || []) as TenantUser[]);
    } catch (err: any) {
      toast.error(err.message || "Failed to load users");
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const handleSetPassword = async () => {
    if (!passwordUser || newPassword.length < 6) return;
    setIsSettingPassword(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");
      const res = await fetch("/api/public/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ userId: passwordUser.id, newPassword }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Failed to set password");
      toast.success(`Password updated for ${passwordUser.name}`);
      setPasswordUser(null);
      setNewPassword("");
    } catch (err: any) {
      toast.error(err.message || "Failed to set password");
    } finally {
      setIsSettingPassword(false);
    }
  };

  const openConfigDialog = async (tenant: Tenant) => {
    setConfigTenant(tenant);
    const products = tenant.enabled_products ?? { buddy: true, customer_portal: true };
    setConfigProducts({ buddy: products.buddy !== false, customer_portal: products.customer_portal !== false });
    setConfigAiLimit(tenant.ai_monthly_limit != null ? String(tenant.ai_monthly_limit) : "");
    setConfigModel(tenant.ai_model || "");
    setAiUsage(null);
    // Load current month usage
    const month = new Date().toISOString().slice(0, 7);
    const { data } = await (supabase as any)
      .from("ai_usage")
      .select("*")
      .eq("tenant_id", tenant.id)
      .eq("month", month)
      .maybeSingle();
    if (data) setAiUsage(data as AiUsageRow);
  };

  const handleSaveConfig = async () => {
    if (!configTenant) return;
    setIsSavingConfig(true);
    try {
      const limit = configAiLimit.trim() === "" ? null : Math.max(0, parseInt(configAiLimit, 10));
      if (configAiLimit.trim() !== "" && (isNaN(limit as number) || (limit as number) < 0)) {
        toast.error("AI limit must be a positive number or empty for unlimited");
        return;
      }
      const { error } = await (supabase as any)
        .from("tenants")
        .update({
          ai_monthly_limit: limit,
          ai_model: configModel || null,
          enabled_products: configProducts,
        })
        .eq("id", configTenant.id);
      if (error) throw error;
      toast.success(`Configuration updated for ${configTenant.name}`);
      setConfigTenant(null);
      fetchTenants();
    } catch (err: any) {
      toast.error(err.message || "Failed to save configuration");
    } finally {
      setIsSavingConfig(false);
    }
  };

  const generateSlug = (name: string) => {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  };

  const handleSaveTenant = async () => {
    if (!tenantName.trim() || !tenantSlug.trim()) {
      toast.error("Name and slug are required");
      return;
    }

    try {
      if (editingTenant) {
        const { error } = await supabase
          .from("tenants")
          .update({
            name: tenantName,
            slug: tenantSlug,
            logo_url: tenantLogoUrl || null,
          })
          .eq("id", editingTenant.id);
        if (error) throw error;
        toast.success("Tenant updated successfully");
      } else {
        // The new workspace's default teams belong to it, not to the workspace
        // being worked in, so the database creates both together.
        const { error: rpcError } = await (supabase as any).rpc("create_tenant", {
          _name: tenantName,
          _slug: tenantSlug,
          _logo_url: tenantLogoUrl || null,
        });

        // PGRST202: the function is not deployed yet. Create it the old way.
        if (rpcError && rpcError.code !== "PGRST202") throw rpcError;
        if (rpcError) {
          const { data: newTenant, error } = await supabase
            .from("tenants")
            .insert({
              name: tenantName,
              slug: tenantSlug,
              logo_url: tenantLogoUrl || null,
            })
            .select("id")
            .single();
          if (error) throw error;

          const { error: teamsError } = await supabase.from("teams").insert(
            SYSTEM_TEAMS.map((t) => ({
              name: t.name,
              slug: t.slug,
              color: t.color,
              is_system: true,
              sort_order: t.sort_order,
              tenant_id: newTenant.id,
            })),
          );
          if (teamsError) throw teamsError;
        }

        toast.success("Tenant created successfully");
      }

      setIsDialogOpen(false);
      resetForm();
      fetchTenants();
    } catch (error: any) {
      toast.error(error.message || "Failed to save tenant");
    }
  };

  const handleToggleActive = async (tenant: Tenant) => {
    try {
      const { error } = await supabase
        .from("tenants")
        .update({ is_active: !tenant.is_active })
        .eq("id", tenant.id);
      if (error) throw error;
      toast.success(`Tenant ${!tenant.is_active ? "activated" : "deactivated"}`);
      fetchTenants();
    } catch (error: any) {
      toast.error(error.message || "Failed to toggle tenant");
    }
  };

  const handleCreateManager = async () => {
    if (!managerEmail || !managerPassword || !managerName || !selectedTenantForManager) {
      toast.error("All fields are required");
      return;
    }

    setIsCreatingManager(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      const { data, error } = await invokeApi("create-user", {
        body: {
          email: managerEmail,
          password: managerPassword,
          name: managerName,
          team: "admin",
          tenant_id: selectedTenantForManager,
        },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      toast.success(`Admin ${managerName} created for tenant`);
      setIsManagerDialogOpen(false);
      setManagerEmail("");
      setManagerPassword("");
      setManagerName("");
      setSelectedTenantForManager("");
      fetchTenants();
    } catch (error: any) {
      toast.error(error.message || "Failed to create admin");
    } finally {
      setIsCreatingManager(false);
    }
  };

  const resetForm = () => {
    setTenantName("");
    setTenantSlug("");
    setTenantLogoUrl("");
    setEditingTenant(null);
  };

  const openEditDialog = (tenant: Tenant) => {
    setEditingTenant(tenant);
    setTenantName(tenant.name);
    setTenantSlug(tenant.slug);
    setTenantLogoUrl(tenant.logo_url || "");
    setIsDialogOpen(true);
  };

  const openCreateDialog = () => {
    resetForm();
    setIsDialogOpen(true);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="shadow-sm">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="portal-heading flex items-center gap-2">
                <Building2 className="h-4 w-4 text-primary" />
                Tenant Management
              </CardTitle>
              <CardDescription>
                Create and manage tenants for different organisations. Each tenant has isolated data
                and settings.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setIsManagerDialogOpen(true)}
                className="gap-2"
              >
                <UserPlus className="h-4 w-4" />
                Add tenant admin
              </Button>
              <Button onClick={openCreateDialog} className="gap-2">
                <Plus className="h-4 w-4" />
                New Tenant
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {tenants.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Building2 className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No tenants yet. Create your first tenant to get started.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Organisation</TableHead>
                  <TableHead>Slug</TableHead>
                  <TableHead className="text-center">Users</TableHead>
                  <TableHead className="text-center">Projects</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tenants.map((tenant) => {
                  const stats = tenantStats.get(tenant.id);
                  return (
                    <TableRow key={tenant.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                            <Building2 className="h-5 w-5 text-primary" />
                          </div>
                          <div>
                            <p className="font-medium">{tenant.name}</p>
                            {tenant.logo_url && (
                              <p className="text-xs text-muted-foreground truncate max-w-[200px]">
                                {tenant.logo_url}
                              </p>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <code className="text-sm bg-muted px-2 py-1 rounded">{tenant.slug}</code>
                      </TableCell>
                      <TableCell className="text-center">
                        <button
                          className="inline-flex items-center justify-center gap-1.5 hover:text-primary transition-colors cursor-pointer"
                          onClick={() => openUsersDialog(tenant)}
                        >
                          <Users className="h-4 w-4 text-muted-foreground" />
                          <span className="underline decoration-dotted underline-offset-2">{stats?.user_count || 0}</span>
                        </button>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <FolderKanban className="h-4 w-4 text-muted-foreground" />
                          <span>{stats?.project_count || 0}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant={tenant.is_active ? "default" : "secondary"}>
                          {tenant.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {new Date(tenant.created_at).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Products & AI limits"
                            onClick={() => openConfigDialog(tenant)}
                          >
                            <Settings2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Set up this account"
                            onClick={() => setAccessTarget(tenant)}
                          >
                            <ShieldCheck className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => openEditDialog(tenant)}>
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Switch
                            checked={tenant.is_active}
                            onCheckedChange={() => handleToggleActive(tenant)}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create/Edit Tenant Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTenant ? "Edit Tenant" : "Create New Tenant"}</DialogTitle>
            <DialogDescription>
              {editingTenant
                ? "Update tenant details."
                : "Create a new tenant for an organisation."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Organisation Name</Label>
              <Input
                value={tenantName}
                onChange={(e) => {
                  setTenantName(e.target.value);
                  if (!editingTenant) setTenantSlug(generateSlug(e.target.value));
                }}
                placeholder="Acme Corp"
              />
            </div>
            <div className="space-y-2">
              <Label>Slug (URL identifier)</Label>
              <Input
                value={tenantSlug}
                onChange={(e) => setTenantSlug(e.target.value)}
                placeholder="acme-corp"
              />
            </div>
            <div className="space-y-2">
              <Label>Logo URL (optional)</Label>
              <Input
                value={tenantLogoUrl}
                onChange={(e) => setTenantLogoUrl(e.target.value)}
                placeholder="https://example.com/logo.png"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveTenant}>{editingTenant ? "Update" : "Create"} Tenant</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Manager Dialog */}
      <Dialog open={isManagerDialogOpen} onOpenChange={setIsManagerDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add tenant admin</DialogTitle>
            <DialogDescription>
              Create a workspace admin for a tenant. They can manage users, settings, integrations
              and projects in that workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Tenant</Label>
              <Select value={selectedTenantForManager} onValueChange={setSelectedTenantForManager}>
                <SelectTrigger>
                  <SelectValue placeholder="Select tenant" />
                </SelectTrigger>
                <SelectContent>
                  {tenants
                    .filter((t) => t.is_active)
                    .map((tenant) => (
                      <SelectItem key={tenant.id} value={tenant.id}>
                        {tenant.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Admin name</Label>
              <Input
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                placeholder="John Doe"
              />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={managerEmail}
                onChange={(e) => setManagerEmail(e.target.value)}
                placeholder="john@acme.com"
              />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <Input
                type="password"
                value={managerPassword}
                onChange={(e) => setManagerPassword(e.target.value)}
                placeholder="••••••••"
                minLength={6}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsManagerDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateManager} disabled={isCreatingManager}>
              {isCreatingManager ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Creating...
                </>
              ) : (
                "Create admin"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Support access: deliberate, time-boxed, and on the record. */}
      <Dialog
        open={!!accessTarget}
        onOpenChange={(o) => {
          if (!o) {
            setAccessTarget(null);
            setAccessReason("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Set up {accessTarget?.name}</DialogTitle>
            <DialogDescription>
              The app will read and write as this workspace until the access expires or you leave
              it. A record of this is kept and is visible to them.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">Who gets access</Label>
              <Select value={accessGrantee} onValueChange={setAccessGrantee}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="self">Me — enter now</SelectItem>
                  {staff.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">Works as</Label>
              <Select
                value={accessRole}
                onValueChange={(v) => setAccessRole(v as SupportAccessRole)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manager">Manager — projects, checklists and users</SelectItem>
                  <SelectItem value="admin">
                    Admin — also integrations, credentials and API keys
                  </SelectItem>
                  <SelectItem value="gokwik_general">General — view only</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-2xs text-muted-foreground">
                Replaces their own role inside this workspace for as long as the access lasts.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">Access for</Label>
              <Select value={accessDays} onValueChange={setAccessDays}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 day</SelectItem>
                  <SelectItem value="3">3 days</SelectItem>
                  <SelectItem value="7">7 days</SelectItem>
                  <SelectItem value="14">14 days</SelectItem>
                  <SelectItem value="30">30 days</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">Reason</Label>
              <Input
                value={accessReason}
                onChange={(e) => setAccessReason(e.target.value)}
                placeholder="e.g. Initial workspace setup"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccessTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={!accessReason.trim() || startAccess.isPending}
              onClick={() =>
                accessTarget &&
                startAccess.mutate(
                  {
                    tenantId: accessTarget.id,
                    tenantName: accessTarget.name,
                    days: Number(accessDays),
                    reason: accessReason.trim(),
                    role: accessRole,
                    grantTo: accessGrantee === "self" ? undefined : accessGrantee,
                  },
                  { onSuccess: () => setAccessTarget(null) },
                )
              }
            >
              {startAccess.isPending
                ? "Granting…"
                : accessGrantee === "self"
                  ? "Enter workspace"
                  : "Grant access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Set Password Dialog */}
      <Dialog open={!!passwordUser} onOpenChange={(o) => { if (!o) { setPasswordUser(null); setNewPassword(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Set Password</DialogTitle>
            <DialogDescription>
              Set a new password for {passwordUser?.name} ({passwordUser?.email})
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); handleSetPassword(); }} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>New Password</Label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 6 characters"
                minLength={6}
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPasswordUser(null)}>Cancel</Button>
              <Button type="submit" disabled={newPassword.length < 6 || isSettingPassword}>
                {isSettingPassword ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Setting...</> : "Set Password"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Products & AI Limits Dialog */}
      <Dialog open={!!configTenant} onOpenChange={(o) => { if (!o) setConfigTenant(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings2 className="h-4 w-4" />
              {configTenant?.name} — Configuration
            </DialogTitle>
            <DialogDescription>
              Enable or disable products and set AI usage limits for this workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-2">
            {/* Product toggles */}
            <div className="space-y-3">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Products</Label>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Bot className="h-4 w-4 text-primary" />
                    <div>
                      <p className="text-sm font-medium">Buddy</p>
                      <p className="text-xs text-muted-foreground">AI assistant for the workspace</p>
                    </div>
                  </div>
                  <Switch
                    checked={configProducts.buddy}
                    onCheckedChange={(v) => setConfigProducts((p) => ({ ...p, buddy: v }))}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Globe className="h-4 w-4 text-primary" />
                    <div>
                      <p className="text-sm font-medium">Customer Portal</p>
                      <p className="text-xs text-muted-foreground">Merchant-facing portal with AI chat</p>
                    </div>
                  </div>
                  <Switch
                    checked={configProducts.customer_portal}
                    onCheckedChange={(v) => setConfigProducts((p) => ({ ...p, customer_portal: v }))}
                  />
                </div>
              </div>
            </div>

            {/* AI model */}
            <div className="space-y-3">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">AI Model</Label>
              <div className="space-y-2">
                <Select value={configModel || "__default__"} onValueChange={(v) => setConfigModel(v === "__default__" ? "" : v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Default (Opus 5)" />
                  </SelectTrigger>
                  <SelectContent>
                    {AI_MODELS.map((m) => (
                      <SelectItem key={m.id} value={m.id || "__default__"}>
                        <span className="font-medium">{m.label}</span>
                        <span className="ml-2 text-muted-foreground">— {m.description}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Controls which Claude model Buddy uses. Lower-tier models use fewer tokens per request.
                </p>
              </div>
            </div>

            {/* AI usage limit */}
            <div className="space-y-3">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">AI Usage</Label>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-warning-strong" />
                  <Label className="text-sm">Monthly token limit</Label>
                </div>
                <Input
                  type="number"
                  value={configAiLimit}
                  onChange={(e) => setConfigAiLimit(e.target.value)}
                  placeholder="Unlimited"
                  min={0}
                  step={100000}
                />
                <p className="text-xs text-muted-foreground">
                  Leave empty for unlimited. 1M tokens ≈ $3–15 depending on model.
                </p>
              </div>
              {aiUsage && (
                <div className="rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
                  <p className="font-medium">This month's usage</p>
                  <div className="mt-1 grid grid-cols-3 gap-2 text-xs text-muted-foreground">
                    <div>
                      <span className="font-semibold tabular-nums text-foreground">
                        {((aiUsage.input_tokens + aiUsage.output_tokens) / 1_000_000).toFixed(2)}M
                      </span>
                      <br />tokens
                    </div>
                    <div>
                      <span className="font-semibold tabular-nums text-foreground">
                        {aiUsage.request_count.toLocaleString()}
                      </span>
                      <br />requests
                    </div>
                    <div>
                      <span className="font-semibold tabular-nums text-foreground">
                        {configAiLimit.trim()
                          ? `${Math.max(0, Math.round(100 - ((aiUsage.input_tokens + aiUsage.output_tokens) / parseInt(configAiLimit, 10)) * 100))}%`
                          : "∞"}
                      </span>
                      <br />remaining
                    </div>
                  </div>
                  {configAiLimit.trim() && parseInt(configAiLimit, 10) > 0 && (
                    <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{
                          width: `${Math.min(100, ((aiUsage.input_tokens + aiUsage.output_tokens) / parseInt(configAiLimit, 10)) * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
              {!aiUsage && (
                <p className="text-xs text-muted-foreground italic">No AI usage this month.</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfigTenant(null)}>Cancel</Button>
            <Button onClick={handleSaveConfig} disabled={isSavingConfig}>
              {isSavingConfig ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving...</> : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tenant Users Dialog */}
      <Dialog open={!!usersTenant} onOpenChange={(o) => { if (!o) setUsersTenant(null); }}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-4 w-4" />
              {usersTenant?.name} — Users
            </DialogTitle>
            <DialogDescription>
              {tenantUsers.length} user{tenantUsers.length !== 1 ? "s" : ""} in this workspace
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-y-auto flex-1 -mx-6 px-6">
            {isLoadingUsers ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : tenantUsers.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">No users in this workspace.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Last Login</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tenantUsers.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">{u.name}</TableCell>
                      <TableCell className="text-muted-foreground">{u.email}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="capitalize">{u.team}</Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {u.last_login
                          ? new Date(u.last_login).toLocaleDateString()
                          : "Never"}
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Set password"
                          onClick={() => { setPasswordUser(u); setNewPassword(""); }}
                        >
                          <KeyRound className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
