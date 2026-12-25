import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminUsersQuery, type AdminUser } from "../../lib/queries";
import { apiUrl, app } from "../../lib/api";
import { roleLabel, type UserRole } from "../../lib/useCurrentUser";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "../../components/ui/dialog";
import { Users, Search, Loader2, ShieldAlert, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { LoadingCentered } from "../../components/LoadingSpinner";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/users")({
  component: AdminUsersPage,
});

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "userRole", label: "Student" },
  { value: "teacherRole", label: "Teacher" },
  { value: "adminRole", label: "Admin" },
];

function AdminUsersPage() {
  const qc = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [banTarget, setBanTarget] = useState<AdminUser | null>(null);
  const [banReason, setBanReason] = useState("");
  const [memberEmail, setMemberEmail] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading: loading } = useQuery(adminUsersQuery({ search, page }));
  const users: AdminUser[] = (data as any)?.users ?? [];
  const total: number = (data as any)?.total ?? 0;
  const totalPages: number = (data as any)?.totalPages ?? 1;

  const roleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      const { error } = await (app.api.users as any)[userId].role.patch({ role });
      if (error) throw error;
    },
    onSuccess: (_, { role }) => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success(`Role updated to ${roleLabel(role as UserRole)}`);
    },
    onError: () => toast.error("Failed to update role"),
  });

  const banMutation = useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason: string }) => {
      const { error } = await (app.api.users as any)[userId].ban.patch({ reason });
      if (error) throw error;
    },
    onSuccess: (_, { userId }) => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success(`${users.find((u) => u.id === userId)?.name ?? "User"} has been banned`);
      setBanTarget(null);
      setBanReason("");
    },
    onError: () => toast.error("Failed to ban user"),
  });

  const unbanMutation = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await (app.api.users as any)[userId].unban.patch();
      if (error) throw error;
    },
    onSuccess: (_, userId) => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success(`${users.find((u) => u.id === userId)?.name ?? "User"} has been unbanned`);
    },
    onError: () => toast.error("Failed to unban user"),
  });

  const addMemberMutation = useMutation({
    mutationFn: async (email: string) => {
      const response = await fetch(apiUrl("/api/organizations/members"), {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, role: "member" }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? "Unable to add member");
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
      setMemberEmail("");
      toast.success("Member added to this organization");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const from = total === 0 ? 0 : (page - 1) * 20 + 1;
  const to = Math.min(page * 20, total);

  const initials = (name: string) =>
    name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);

  return (
    <div className="p-4 sm:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Users</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Manage members of the active organization</p>
      </div>

      <form
        className="flex flex-col sm:flex-row gap-2 max-w-xl mb-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (memberEmail.trim()) addMemberMutation.mutate(memberEmail.trim());
        }}
      >
        <Input
          placeholder="Add existing user by email"
          value={memberEmail}
          onChange={(e) => setMemberEmail(e.target.value)}
          className="border-slate-200 bg-white"
        />
        <Button type="submit" disabled={addMemberMutation.isPending || !memberEmail.trim()}>
          Add member
        </Button>
      </form>

      <div className="relative max-w-sm mb-5">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input placeholder="Search by name or email…" value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)} className="pl-9 border-slate-200 bg-white" />
      </div>

      {loading ? (
        <LoadingCentered />
      ) : users.length === 0 ? (
        <div className="text-center py-20 text-muted-foreground">
          <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-3">
            <Users className="w-7 h-7 opacity-40" />
          </div>
          <p className="font-medium">No users found</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b">
                {["User", "Email", "Role", "Bookings", "Joined", "Status", "Actions"].map((h) => (
                  <th key={h} className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {users.map((u) => {
                const currentRole = (u.role ?? "userRole") as UserRole;
                const isRoleActing = roleMutation.isPending && (roleMutation.variables as any)?.userId === u.id;
                const isBanActing = (banMutation.isPending && (banMutation.variables as any)?.userId === u.id) ||
                  (unbanMutation.isPending && unbanMutation.variables === u.id);

                return (
                  <tr key={u.id} className={`hover:bg-slate-50 transition-colors ${u.banned ? "opacity-60" : ""}`}>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        {u.image ? (
                          <img src={u.image} alt={u.name} loading="lazy" decoding="async" className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-slate-200" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                            {initials(u.name)}
                          </div>
                        )}
                        <span className="font-medium text-slate-800 truncate max-w-32">{u.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-muted-foreground truncate max-w-44">{u.email}</td>
                    <td className="px-4 py-3.5">
                      <select
                        value={currentRole}
                        onChange={(e) => roleMutation.mutate({ userId: u.id, role: e.target.value })}
                        disabled={isRoleActing}
                        className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
                      >
                        {ROLE_OPTIONS.map(({ value, label }) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <CalendarDays className="w-3.5 h-3.5" />
                        {u._count?.bookings ?? 0}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-muted-foreground whitespace-nowrap text-xs">
                      {new Date(u.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    </td>
                    <td className="px-4 py-3.5">
                      {u.banned ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 text-red-700 border border-red-200 rounded-full text-xs font-medium">
                            <ShieldAlert className="w-3 h-3" /> Banned
                          </span>
                          {u.banReason && <p className="text-xs text-muted-foreground mt-0.5 max-w-28 truncate">{u.banReason}</p>}
                        </div>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-xs font-medium">Active</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {u.banned ? (
                        <Button size="sm" variant="outline" onClick={() => unbanMutation.mutate(u.id)}
                          disabled={isBanActing} className="h-7 text-xs">
                          {isBanActing ? <Loader2 className="w-3 h-3 animate-spin" /> : "Unban"}
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline"
                          onClick={() => { setBanTarget(u); setBanReason(""); }}
                          disabled={isBanActing}
                          className="h-7 text-xs text-red-600 border-red-200 hover:bg-red-50">
                          Ban
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-5 py-3 border-t text-sm">
              <span className="text-muted-foreground text-xs">
                {from}–{to} จาก {total} ผู้ใช้
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="h-7 px-2"
                  onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">หน้า {page}/{totalPages}</span>
                <Button variant="outline" size="sm" className="h-7 px-2"
                  onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <Dialog open={!!banTarget} onOpenChange={(open) => { if (!open) setBanTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Ban User</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            You are about to ban <strong>{banTarget?.name}</strong>. They will no longer be able to sign in.
          </p>
          <div className="space-y-1.5 py-2">
            <Label htmlFor="banreason">Reason</Label>
            <Input id="banreason" placeholder="e.g. Repeated misuse of booking system"
              value={banReason} onChange={(e) => setBanReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBanTarget(null)}>Cancel</Button>
            <Button variant="destructive"
              onClick={() => { if (!banTarget || !banReason.trim()) { toast.error("Please enter a reason"); return; } banMutation.mutate({ userId: banTarget.id, reason: banReason }); }}
              disabled={banMutation.isPending}>
              {banMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Ban User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
