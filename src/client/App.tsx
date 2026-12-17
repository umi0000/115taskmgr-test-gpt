import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowSquareOut, Bell, CaretDown, CheckCircle, FilePlus, Gear, SignOut, UserCircle } from "@phosphor-icons/react";
import { ApiClientError, changePassword, createTask, getMembers, getMe, getOverview, getTask, getTasks, loginWithPassword, logout } from "./api";
import {
  DashboardIcon,
  EmptyState,
  Modal,
  PageHeader,
  StatCard,
  TaskDetailPanel,
  TaskFilters,
  TaskForm,
  TaskTable,
  type PageKey,
} from "./components";
import type { CurrentUser } from "../shared/types";

function LoginPage() {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await loginWithPassword(username, password);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "登录失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return <main className="login-shell"><div className="login-card"><div className="brand-lockup"><div className="brand-logo"><span>ST</span></div><div><strong>Studio Taskboard</strong><span>工作室任务分配</span></div></div><div className="login-copy"><p className="eyebrow">WORKSPACE ACCESS</p><h1>让每一项工作<br /><em>都有明确的下一步</em></h1><p>通过工作室统一身份认证登录，查看任务、认领工作并跟踪补助审核。</p></div><form className="password-login-form" onSubmit={submit}><label>账号<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} /></label><label>密码<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary login-button" type="submit" disabled={submitting}>{submitting ? "登录中…" : "账号密码登录"}</button></form><div className="login-divider"><span>或</span></div><a className="button button-secondary login-button" href="/auth/login">使用 Keycloak 登录<ArrowSquareOut size={18} /></a><p className="login-footnote">首次使用本地账号请使用 admin / admin，登录后必须修改密码。</p></div></main>;
}

function PasswordChangePage({ user }: { user: CurrentUser }) {
  const [currentPassword, setCurrentPassword] = useState("admin");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "修改失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return <main className="login-shell"><div className="login-card"><div className="brand-lockup"><div className="brand-logo"><span>ST</span></div><div><strong>Studio Taskboard</strong><span>安全设置</span></div></div><div className="login-copy compact"><p className="eyebrow">FIRST LOGIN</p><h1>先设置一个<br /><em>新的登录密码</em></h1><p>{user.displayName}，默认密码仅用于首次登录，修改后才能进入任务面板。</p></div><form className="password-login-form" onSubmit={submit}><label>当前密码<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label><label>新密码<input type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="至少 8 位" /></label><label>确认新密码<input type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary login-button" type="submit" disabled={submitting}>{submitting ? "保存中…" : "保存新密码"}</button></form></div></main>;
}

function LoadingScreen() {
  return <main className="loading-shell"><div className="loading-mark" /><span>正在载入工作台…</span></main>;
}

function AppShell({ user, page, onPageChange, onLogout, children, reviewCount }: { user: CurrentUser; page: PageKey; onPageChange: (page: PageKey) => void; onLogout: () => void; children: ReactNode; reviewCount: number }) {
  const nav: Array<{ key: PageKey; label: string }> = user.role === "admin" ? [{ key: "overview", label: "总览" }, { key: "tasks", label: "全部任务" }, { key: "review", label: "待审核" }, { key: "members", label: "成员" }] : [{ key: "overview", label: "我的工作台" }, { key: "tasks", label: "我的任务" }];
  return <div className="workspace-shell"><aside className="sidebar"><div className="sidebar-brand"><div className="brand-logo small"><span>ST</span></div><div><strong>Studio</strong><span>Taskboard</span></div></div><nav className="sidebar-nav" aria-label="主导航">{nav.map((item) => <button key={item.key} className={page === item.key ? "active" : ""} onClick={() => onPageChange(item.key)}><DashboardIcon page={item.key} /><span>{item.label}</span>{item.key === "review" && reviewCount > 0 && <b className="nav-count">{reviewCount}</b>}</button>)}</nav><div className="sidebar-footer"><div className="sidebar-note"><Gear size={18} /><span>角色由 Keycloak 管理</span></div><button className="sidebar-external" onClick={() => window.open("https://keycloak.org", "_blank", "noopener,noreferrer")}><ArrowSquareOut size={16} />身份认证设置</button></div></aside><div className="workspace-main"><header className="topbar"><div className="mobile-brand"><div className="brand-logo small"><span>ST</span></div><strong>Taskboard</strong></div><div className="topbar-actions"><button className="icon-button" aria-label="通知"><Bell size={20} /></button><div className="user-menu"><div className="avatar">{user.displayName.slice(0, 1)}</div><div className="user-meta"><strong>{user.displayName}</strong><span>{user.role === "admin" ? "管理员" : "成员"}</span></div><CaretDown size={16} /></div><button className="icon-button" onClick={onLogout} aria-label="退出登录"><SignOut size={20} /></button></div></header><main className="workspace-content">{children}</main></div></div>;
}

function DashboardPage({ user, onSelectTask, onPageChange }: { user: CurrentUser; onSelectTask: (id: string) => void; onPageChange: (page: PageKey) => void }) {
  const overview = useQuery({ queryKey: ["overview"], queryFn: getOverview });
  const tasks = useQuery({ queryKey: ["tasks", "dashboard", user.id], queryFn: () => getTasks({ view: user.role === "admin" ? "all" : "mine", limit: "6" }) });
  if (overview.isLoading || tasks.isLoading) return <LoadingScreen />;
  if (overview.isError || tasks.isError || !overview.data || !tasks.data) return <EmptyState title="数据暂时不可用" description="刷新页面后重试。" />;
  const data = overview.data;
  return <><PageHeader eyebrow={user.role === "admin" ? "STUDIO OVERVIEW" : "MY WORKSPACE"} title={user.role === "admin" ? "今天，工作流到哪一步了？" : `你好，${user.displayName}`} description={user.role === "admin" ? "用一张面板掌握任务、成员和补助审核。" : "从当前任务开始，保持每一项交付都可追踪。"} action={user.role === "admin" ? <button className="button button-primary" onClick={() => onPageChange("tasks")}><FilePlus size={18} />新建任务</button> : undefined} /><div className="stats-grid"><StatCard label="进行中" value={data.inProgress} detail="正在处理的任务" tone="teal" /><StatCard label="待审核" value={data.inReview} detail="需要管理员确认" tone="orange" /><StatCard label="可认领" value={data.available} detail="等待成员加入" /><StatCard label="已完成补助" value={`¥${(data.approvedSubsidyCents / 100).toFixed(0)}`} detail="已审核冻结金额" tone="green" /></div><div className="dashboard-grid"><section><div className="section-heading page-section-heading"><div><h2>{user.role === "admin" ? "最近任务" : "我的任务"}</h2><span>按最近更新排序</span></div><button className="text-button" onClick={() => onPageChange("tasks")}>查看全部 <ArrowSquareOut size={16} /></button></div><TaskTable tasks={tasks.data.tasks} onSelect={onSelectTask} onRefresh={() => tasks.refetch()} /></section><aside className="dashboard-aside"><div className="insight-card"><div className="insight-icon"><UserCircle size={22} /></div><div><strong>{user.role === "admin" ? "审核优先" : "先从可认领开始"}</strong><p>{user.role === "admin" ? "待审核任务会在任务详情中按成员逐项通过。" : "多成员任务允许协作，你可以先认领再开始处理。"}</p></div><button className="button button-secondary" onClick={() => onPageChange(user.role === "admin" ? "review" : "tasks")}>{user.role === "admin" ? "进入审核" : "查看任务"}</button></div></aside></div></>;
}

function TasksPage({ user, onSelectTask, onOpenCreate }: { user: CurrentUser; onSelectTask: (id: string) => void; onOpenCreate: () => void }) {
  const [view, setView] = useState<"all" | "mine" | "available">(user.role === "admin" ? "all" : "mine");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const tasks = useQuery({ queryKey: ["tasks", view, status, search, user.id], queryFn: () => getTasks({ view, status: status || undefined, q: search || undefined }) });
  if (tasks.isLoading) return <LoadingScreen />;
  if (tasks.isError || !tasks.data) return <EmptyState title="任务加载失败" description="刷新后重试。" />;
  return <><PageHeader eyebrow="TASKS" title={user.role === "admin" ? "全部任务" : "任务列表"} description={user.role === "admin" ? "创建、分配并追踪工作室的所有任务。" : "查看已参与任务，也可以认领新的协作任务。"} action={user.role === "admin" ? <button className="button button-primary" onClick={onOpenCreate}><FilePlus size={18} />新建任务</button> : undefined} /><TaskFilters view={view} status={status} search={search} onViewChange={setView} onStatusChange={setStatus} onSearch={setSearch} /><TaskTable tasks={tasks.data.tasks} onSelect={onSelectTask} onRefresh={() => tasks.refetch()} /></>;
}

function MembersPage() {
  const members = useQuery({ queryKey: ["members"], queryFn: getMembers });
  return <><PageHeader eyebrow="MEMBERS" title="成员目录" description="已通过 Keycloak 登录过的工作室成员，可用于任务分配。" />{members.isLoading ? <LoadingScreen /> : <div className="member-grid">{members.data?.members.map((member) => <article className="member-card" key={member.id}><div className="avatar large">{member.display_name.slice(0, 1)}</div><div><strong>{member.display_name}</strong><span>{member.email}</span><small>{member.role === "admin" ? "管理员" : "成员"}</small></div></article>)}</div>}</>;
}

function ReviewPage({ onSelectTask }: { onSelectTask: (id: string) => void }) {
  const tasks = useQuery({ queryKey: ["tasks", "review"], queryFn: () => getTasks({ view: "all", status: "in_review" }) });
  if (tasks.isLoading) return <LoadingScreen />;
  if (tasks.isError || !tasks.data) return <EmptyState title="审核队列加载失败" description="刷新后重试。" />;
  return <><PageHeader eyebrow="REVIEW QUEUE" title="待审核" description="逐位确认成员提交的完成结果，审核通过后任务才会完成。" />{tasks.data.tasks.length ? <TaskTable tasks={tasks.data.tasks} onSelect={onSelectTask} onRefresh={() => tasks.refetch()} /> : <EmptyState title="审核队列为空" description="成员提交完成后，任务会出现在这里。" icon={<CheckCircle size={28} />} />}</>;
}

export function App() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: getMe, retry: false });
  const [page, setPage] = useState<PageKey>("overview");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const task = useQuery({ queryKey: ["task", selectedTaskId], queryFn: () => getTask(selectedTaskId!), enabled: Boolean(selectedTaskId) });
  const members = useQuery({ queryKey: ["members"], queryFn: getMembers, enabled: me.data?.role === "admin" });
  const createMutation = useMutation({ mutationFn: createTask, onSuccess: async () => { setCreateOpen(false); await queryClient.invalidateQueries({ queryKey: ["tasks"] }); await queryClient.invalidateQueries({ queryKey: ["overview"] }); } });
  const reviewCount = useQuery({ queryKey: ["review-count"], queryFn: () => getTasks({ view: "all", status: "in_review" }), enabled: me.data?.role === "admin" }).data?.tasks.length ?? 0;
  const action = async (callback: () => Promise<void>) => { await callback(); await queryClient.invalidateQueries({ queryKey: ["overview"] }); await queryClient.invalidateQueries({ queryKey: ["tasks"] }); await queryClient.invalidateQueries({ queryKey: ["task", selectedTaskId] }); };
  const authError = me.error instanceof ApiClientError && me.error.status === 401;
  if (me.isLoading) return <LoadingScreen />;
  if (authError) return <LoginPage />;
  if (me.isError || !me.data) return <EmptyState title="无法加载账号" description="请刷新页面或重新登录。" />;
  const user = me.data;
  if (user.mustChangePassword) return <PasswordChangePage user={user} />;
  const memberDirectory = members.data?.members ?? [];
  return <AppShell user={user} page={page} onPageChange={setPage} reviewCount={reviewCount} onLogout={async () => { await logout(); window.location.href = "/"; }}>
    {page === "overview" && <DashboardPage user={user} onSelectTask={setSelectedTaskId} onPageChange={setPage} />}
    {page === "tasks" && <TasksPage user={user} onSelectTask={setSelectedTaskId} onOpenCreate={() => setCreateOpen(true)} />}
    {page === "review" && user.role === "admin" && <ReviewPage onSelectTask={setSelectedTaskId} />}
    {page === "members" && user.role === "admin" && <MembersPage />}
    {selectedTaskId && task.data && <TaskDetailPanel task={task.data} user={user} members={memberDirectory} onClose={() => setSelectedTaskId(null)} onRefresh={() => task.refetch()} onAction={action} />}
    {createOpen && user.role === "admin" && <Modal title="创建新任务" onClose={() => setCreateOpen(false)}><TaskForm members={memberDirectory} onSubmit={async (payload) => { await createMutation.mutateAsync(payload); }} onCancel={() => setCreateOpen(false)} /></Modal>}
  </AppShell>;
}
