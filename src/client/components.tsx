import { useState, type FormEvent, type ReactNode } from "react";
import {
  Archive,
  ArrowClockwise,
  ArrowRight,
  Check,
  CheckCircle,
  ClipboardText,
  Clock,
  Coin,
  DotsThree,
  FilePlus,
  Funnel,
  ListBullets,
  MagnifyingGlass,
  UsersThree,
  X,
  XCircle,
} from "@phosphor-icons/react";
import type { CurrentUser, TaskPriority, TaskStatus, TaskSummary } from "../shared/types";
import { assignMember, assignmentAction, reviewAssignment, taskAction, type Member, type TaskDetail } from "./api";
import { priorityLabels, statusLabels } from "./api";

export type PageKey = "overview" | "tasks" | "review" | "members";

export function formatMoney(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`;
}

export function formatDate(value: string | null): string {
  if (!value) return "未设置";
  return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(new Date(value));
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`status-badge status-${status}`}><span className="status-dot" aria-hidden="true" />{statusLabels[status]}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return <header className="page-header"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-description">{description}</p></div>{action}</header>;
}

export function StatCard({ label, value, detail, tone = "default" }: { label: string; value: string | number; detail: string; tone?: string }) {
  return <article className={`stat-card stat-${tone}`}><span className="stat-label">{label}</span><strong>{value}</strong><span className="stat-detail">{detail}</span></article>;
}

export function EmptyState({ title, description, icon = <ClipboardText size={28} /> }: { title: string; description: string; icon?: ReactNode }) {
  return <div className="empty-panel"><div className="empty-icon" aria-hidden="true">{icon}</div><h3>{title}</h3><p>{description}</p></div>;
}

export function TaskTable({ tasks, onSelect, onRefresh }: { tasks: TaskSummary[]; onSelect: (id: string) => void; onRefresh: () => void }) {
  return <div className="table-panel"><div className="table-toolbar"><div><strong>{tasks.length} 项任务</strong><span className="toolbar-hint">列表按最近更新排序</span></div><button className="icon-button" onClick={onRefresh} aria-label="刷新任务列表"><ArrowClockwise size={18} /></button></div>{tasks.length === 0 ? <EmptyState title="没有匹配的任务" description="试试调整筛选条件，或创建第一项任务。" /> : <div className="table-scroll"><table><thead><tr><th>任务</th><th>状态</th><th>负责人</th><th>截止时间</th><th>补助</th><th aria-label="操作" /></tr></thead><tbody>{tasks.map((task) => <tr key={task.id} onClick={() => onSelect(task.id)}><td><div className="task-cell"><strong>{task.title}</strong><span>{priorityLabels[task.priority]}优先级</span></div></td><td><StatusBadge status={task.status} /></td><td><div className="assignee-count"><UsersThree size={16} />{task.assigneeCount ? `${task.assigneeCount} 人` : "待分配"}</div></td><td><div className="due-cell"><Clock size={16} />{formatDate(task.dueAt)}</div></td><td className="money-cell">{formatMoney(task.baseSubsidyCents)}</td><td><ArrowRight size={18} className="row-arrow" /></td></tr>)}</tbody></table></div>}</div>;
}

export function TaskFilters({ view, status, search, onViewChange, onStatusChange, onSearch }: { view: "all" | "mine" | "available"; status: string; search: string; onViewChange: (value: "all" | "mine" | "available") => void; onStatusChange: (value: string) => void; onSearch: (value: string) => void }) {
  return <div className="filter-bar"><div className="segmented-control" role="tablist" aria-label="任务范围"><button className={view === "all" ? "active" : ""} onClick={() => onViewChange("all")}>全部</button><button className={view === "mine" ? "active" : ""} onClick={() => onViewChange("mine")}>我的任务</button><button className={view === "available" ? "active" : ""} onClick={() => onViewChange("available")}>可认领</button></div><label className="search-field"><MagnifyingGlass size={18} aria-hidden="true" /><input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="搜索任务" aria-label="搜索任务" /></label><label className="select-field"><Funnel size={17} aria-hidden="true" /><select value={status} onChange={(event) => onStatusChange(event.target.value)} aria-label="按状态筛选"><option value="">全部状态</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>;
}

export function TaskForm({ members, onSubmit, onCancel }: { members: Member[]; onSubmit: (payload: { title: string; description: string; priority: TaskPriority; dueAt: string | null; baseSubsidyCents: number; claimable: boolean; assignees: Array<{ userId: string; memberSubsidyCents: number | null }> }) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [dueDate, setDueDate] = useState("");
  const [subsidy, setSubsidy] = useState("0");
  const [claimable, setClaimable] = useState(true);
  const [memberId, setMemberId] = useState("");
  const [memberSubsidy, setMemberSubsidy] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await onSubmit({ title, description, priority, dueAt: dueDate ? new Date(`${dueDate}T23:59:59`).toISOString() : null, baseSubsidyCents: Math.round(Number(subsidy) * 100), claimable, assignees: memberId ? [{ userId: memberId, memberSubsidyCents: memberSubsidy ? Math.round(Number(memberSubsidy) * 100) : null }] : [] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "提交失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return <form className="form-stack" onSubmit={submit}><div className="form-grid"><label>任务名称<input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：完成品牌手册初稿" /></label><label>优先级<select value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}>{Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div><label>任务描述<textarea rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="补充背景、交付标准和注意事项" /></label><div className="form-grid"><label>截止日期<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label><label>默认补助（元）<input type="number" min="0" step="0.01" value={subsidy} onChange={(event) => setSubsidy(event.target.value)} /></label></div><label className="checkbox-row"><input type="checkbox" checked={claimable} onChange={(event) => setClaimable(event.target.checked)} /><span>允许成员自行认领</span></label><div className="form-section"><div className="section-heading"><div><strong>初始分配</strong><span>可稍后在任务详情继续添加成员</span></div></div><div className="form-grid"><label>负责人<select value={memberId} onChange={(event) => setMemberId(event.target.value)}><option value="">暂不分配</option>{members.map((member) => <option key={member.id} value={member.id}>{member.display_name} · {member.email}</option>)}</select></label><label>成员覆盖补助（元）<input type="number" min="0" step="0.01" value={memberSubsidy} onChange={(event) => setMemberSubsidy(event.target.value)} disabled={!memberId} placeholder="留空使用默认金额" /></label></div></div>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="button button-ghost" onClick={onCancel}>取消</button><button type="submit" className="button button-primary" disabled={submitting}>{submitting ? "保存中…" : "创建草稿"}</button></div></form>;
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-header"><h2 id="modal-title">{title}</h2><button className="icon-button" onClick={onClose} aria-label="关闭"><X size={20} /></button></div>{children}</section></div>;
}

export function TaskDetailPanel({ task, user, members, onClose, onRefresh, onAction }: { task: TaskDetail; user: CurrentUser; members: Member[]; onClose: () => void; onRefresh: () => void; onAction: (action: () => Promise<void>) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [assignUser, setAssignUser] = useState("");
  const [assignSubsidy, setAssignSubsidy] = useState("");
  const assignedIds = new Set(task.assignments.map((assignment) => assignment.userId));
  const mine = task.assignments.find((assignment) => assignment.userId === user.id);
  const reviewable = task.assignments.filter((assignment) => assignment.status === "submitted");

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><aside className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="detail-title"><div className="detail-header"><div><p className="eyebrow">任务详情</p><h2 id="detail-title">{task.title}</h2><div className="detail-meta"><StatusBadge status={task.status} /><span><Clock size={15} />{formatDate(task.dueAt)}</span><span><Coin size={15} />默认 {formatMoney(task.baseSubsidyCents)}</span></div></div><button className="icon-button" onClick={onClose} aria-label="关闭任务详情"><X size={20} /></button></div><div className="detail-content"><section className="detail-section"><div className="section-heading"><div><h3>任务说明</h3><p>{task.description || "暂无描述"}</p></div></div></section><section className="detail-section"><div className="section-heading"><div><h3>协作者</h3><span>{task.assignments.length} 位成员 · 多人协作任务</span></div>{user.role === "admin" && <span className="detail-action-note">审核通过后补助冻结</span>}</div>{task.assignments.length === 0 ? <p className="muted-copy">还没有成员加入。</p> : <div className="assignment-list">{task.assignments.map((assignment) => <div className="assignment-row" key={assignment.userId}><div className="avatar">{assignment.displayName.slice(0, 1)}</div><div className="assignment-main"><strong>{assignment.displayName}</strong><span>{assignment.source === "self_claim" ? "自行认领" : "管理员分配"} · {assignment.email}</span></div><div className="assignment-state"><StatusBadge status={assignment.status === "approved" ? "completed" : assignment.status === "submitted" ? "in_review" : assignment.status === "in_progress" ? "in_progress" : assignment.status === "rejected" ? "open" : "draft"} /><strong>{formatMoney(assignment.approvedSubsidyCents ?? assignment.effectiveSubsidyCents)}</strong></div>{user.role === "admin" && assignment.status === "submitted" && <div className="inline-actions"><button className="icon-button success" onClick={() => onAction(async () => { await reviewAssignment(task.id, assignment.userId, "approve", ""); onRefresh(); })} aria-label={`通过 ${assignment.displayName}`}><Check size={18} /></button><button className="icon-button danger" onClick={() => { setNote(`驳回 ${assignment.displayName}：`); }} aria-label={`驳回 ${assignment.displayName}`}><XCircle size={18} /></button></div>}</div>)}</div>}{user.role === "admin" && reviewable.length > 0 && <div className="review-box"><label>审核备注<textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="驳回时必须填写原因；通过时可留空" /></label><div className="review-actions">{reviewable.map((assignment) => <div key={assignment.userId}><button className="button button-danger" onClick={() => onAction(async () => { await reviewAssignment(task.id, assignment.userId, "reject", note); setNote(""); onRefresh(); })}>驳回 {assignment.displayName}</button><button className="button button-success" onClick={() => onAction(async () => { await reviewAssignment(task.id, assignment.userId, "approve", note); setNote(""); onRefresh(); })}>通过 {assignment.displayName}</button></div>)}</div></div>}</section>{user.role === "admin" && <section className="detail-section"><div className="section-heading"><div><h3>添加成员</h3><span>可为每位成员设置覆盖补助</span></div></div><div className="form-grid"><label>成员<select value={assignUser} onChange={(event) => setAssignUser(event.target.value)}><option value="">选择成员</option>{members.filter((member) => !assignedIds.has(member.id)).map((member) => <option value={member.id} key={member.id}>{member.display_name}</option>)}</select></label><label>覆盖补助（元）<input type="number" min="0" step="0.01" value={assignSubsidy} onChange={(event) => setAssignSubsidy(event.target.value)} placeholder="留空使用默认金额" /></label></div><button className="button button-secondary full-width" disabled={!assignUser} onClick={() => onAction(async () => { await assignMember(task.id, assignUser, assignSubsidy ? Math.round(Number(assignSubsidy) * 100) : null); setAssignUser(""); setAssignSubsidy(""); onRefresh(); })}><UsersThree size={17} />添加到任务</button></section>}{user.role === "member" && <section className="detail-section member-actions">{!mine && task.claimable && task.status !== "completed" && <button className="button button-primary full-width" onClick={() => onAction(async () => { await taskAction(task.id, "claim"); onRefresh(); })}>认领这项任务</button>}{mine && mine.status === "assigned" && <button className="button button-primary full-width" onClick={() => onAction(async () => { await assignmentAction(task.id, "start"); onRefresh(); })}>开始处理</button>}{mine && ["assigned", "in_progress", "rejected"].includes(mine.status) && <div className="submit-box"><label>完成说明<textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="描述交付结果或补充说明" /></label><button className="button button-primary full-width" onClick={() => onAction(async () => { await assignmentAction(task.id, "submit", note); setNote(""); onRefresh(); })}>提交完成</button></div>}{mine && mine.status === "submitted" && <div className="notice notice-warning"><Clock size={18} />已提交，等待管理员审核。</div>}{mine && mine.status === "approved" && <div className="notice notice-success"><CheckCircle size={18} />已通过审核，冻结补助 {formatMoney(mine.approvedSubsidyCents ?? mine.effectiveSubsidyCents)}。</div>}</section>}</div></aside></div>;
}

export function DashboardIcon({ page }: { page: PageKey }) {
  if (page === "tasks") return <ListBullets size={20} />;
  if (page === "review") return <CheckCircle size={20} />;
  if (page === "members") return <UsersThree size={20} />;
  return <ClipboardText size={20} />;
}
