import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import './tfReact.css';

function fmtHrs(h) {
  if (h == null || Number.isNaN(Number(h))) return '—';
  const n = Number(h);
  if (n < 1) return `${Math.round(n * 60)}m`;
  const hrs = Math.floor(n);
  const mins = Math.round((n - hrs) * 60);
  return mins ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function fmtAdditionalHours(h) {
  return h == null || h === '' ? 'Not saved' : fmtHrs(h);
}

function fmtRequestWorkBalance(task, field) {
  if (!Object.prototype.hasOwnProperty.call(task, 'reschedule_remaining_hours_at_request')) {
    return 'Backend update required; restart or redeploy the API.';
  }
  const reasons = {
    missing_reschedule_request_timestamp: 'Request time is not recorded.',
    missing_work_deadline: 'Employee work deadline is not available.',
    invalid_task_timestamp: 'Task timestamps are invalid.',
  };
  const hours = task[field];
  if (hours == null) {
    return reasons[task.reschedule_work_time_reason] || 'Time balance is unavailable for this task.';
  }
  const value = Number(hours);
  if (value < 0) return `Overdue by ${fmtHrs(Math.abs(value))}`;
  if (value === 0) return 'No time remaining';
  return `${fmtHrs(value)} remaining`;
}

function fmtDateTime(value) {
  if (!value) return '—';
  const raw = String(value).trim();
  const midnight = /^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.0+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.exec(raw);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : midnight?.[1];
  const date = day ? new Date(`${day}T18:30:00+05:30`) : new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
}

function hoursSummary(task) {
  const assigned = Number(task?.original_hours_to_complete ?? task?.hours_to_complete) || 0;
  if (!task?.accepted_at) return { assigned, done: 0, remaining: assigned };
  if (task?.is_on_hold) {
    const remaining = Number(task.hold_remaining_hours != null ? task.hold_remaining_hours : assigned) || 0;
    const done = Math.max(0, Math.round((assigned - remaining) * 100) / 100);
    return { assigned, done, remaining };
  }
  // Fallback without full office-hours engine: prefer assigned − remaining budget if present
  const budget = Number(task.hold_remaining_hours != null ? task.hold_remaining_hours : task.hours_to_complete) || assigned;
  // Without client-side office clock, show budget as remaining and done = assigned − remaining
  const remaining = Math.max(0, budget);
  const done = Math.max(0, Math.round((assigned - remaining) * 100) / 100);
  return { assigned, done, remaining };
}

export default function RescheduleRequests() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [approveTask, setApproveTask] = useState(null);
  const [additionalHours, setAdditionalHours] = useState(0);
  const [changeTarget, setChangeTarget] = useState(false);
  const [targetDate, setTargetDate] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [formMsg, setFormMsg] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/tasks/reschedule-requests');
      setRows(Array.isArray(data) ? data : data.tasks || data.requests || []);
    } catch (e) {
      setError(e.message || 'Failed to load reschedule requests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!approveTask?.id) {
      setPreview(null);
      setPreviewError('');
      return undefined;
    }
    let active = true;
    setPreview(null);
    setPreviewError('');
    const targetValue = changeTarget ? targetDate : approveTask.reschedule_requested_date;
    const params = new URLSearchParams({ additional_hours: String(additionalHours) });
    if (targetValue) params.set('target_date', targetValue);
    api(`/tasks/${approveTask.id}/reschedule-request/preview?${params.toString()}`)
      .then((data) => { if (active) setPreview(data); })
      .catch((e) => { if (active) setPreviewError(e.message || 'Could not calculate target date impact'); });
    return () => { active = false; };
  }, [approveTask?.id, approveTask?.reschedule_requested_date, additionalHours, changeTarget, targetDate]);

  const openApprove = (t) => {
    setApproveTask(t);
    setAdditionalHours(Number(t.reschedule_requested_additional_hours) || 0);
    setChangeTarget(false);
    setTargetDate(String(t.reschedule_requested_date || '').slice(0, 10));
    setFormMsg('');
  };

  const confirmApprove = async () => {
    if (!approveTask?.id) return;
    if (!Number.isFinite(Number(additionalHours)) || Number(additionalHours) < 0) {
      setFormMsg('Additional hours must be a non-negative number.');
      return;
    }
    if (changeTarget && !targetDate) {
      setFormMsg('Please choose a new target date.');
      return;
    }
    setBusyId(approveTask.id);
    try {
      const body = {
        change_target_date: changeTarget,
        additional_hours: Number(additionalHours),
      };
      if (changeTarget) body.target_date = targetDate;
      await api(`/tasks/${approveTask.id}/reschedule-request/approve`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setApproveTask(null);
      await load();
    } catch (e) {
      setFormMsg(e.message || 'Failed');
    } finally {
      setBusyId(null);
    }
  };

  const decideReject = async (id) => {
    setBusyId(id);
    try {
      await api(`/tasks/${id}/reschedule-request/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: '' }),
      });
      await load();
    } catch (e) {
      alert(e.message || 'Failed');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <div className="tfr-empty">Loading requests…</div>;
  if (error) return <div className="tfr-error">{error}</div>;
  if (!rows.length) return <div className="tfr-empty">No pending reschedule requests.</div>;

  const sum = approveTask ? hoursSummary(approveTask) : null;

  return (
    <div className="tfr-list">
      {rows.map((t) => (
        <article key={t.id} className="tfr-card">
          <div className="tfr-card-top">
            <span className="tfr-pill mid">{t.reschedule_status || 'Requested'}</span>
            <span className="tfr-meta">
              {t.target_date || '—'} → {t.reschedule_requested_date || '—'}
            </span>
          </div>
          <h3>{t.description || 'Task'}</h3>
          <p className="tfr-sub">
            {t.assigned_to_user?.full_name || '—'} · {t.reschedule_reason || 'No reason'}
          </p>
          <p className="tfr-sub">
            Additional hours requested: {fmtAdditionalHours(t.reschedule_requested_additional_hours)}
          </p>
          <div className="tfr-actions">
            <button type="button" disabled={busyId === t.id} onClick={() => openApprove(t)}>
              Approve
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busyId === t.id}
              onClick={() => decideReject(t.id)}
            >
              Reject
            </button>
          </div>
        </article>
      ))}

      {approveTask && (
        <div
          className="tfr-modal-backdrop"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 5000,
            background: 'rgba(10,12,25,.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            className="tfr-modal"
            style={{
              background: '#fff',
              borderRadius: 12,
              maxWidth: 480,
              width: '100%',
              padding: 16,
            }}
          >
            <h3 style={{ margin: '0 0 8px' }}>Approve reschedule</h3>
            <p style={{ margin: '0 0 10px', fontSize: 13 }}>
              {approveTask.assigned_to_user?.full_name || 'Employee'} — {approveTask.description || 'Task'}
            </p>
            <p style={{ margin: '0 0 10px', fontSize: 13 }}>
              <strong>Target date being checked:</strong> {preview ? fmtDateTime(preview.target_date) : 'Calculating…'}
            </p>
            <div style={{ background: '#F7F3EC', borderRadius: 8, padding: 12, marginBottom: 12, fontSize: 13 }}>
              <div><strong>Assigned hours:</strong> {fmtHrs(sum.assigned)}</div>
              <div><strong>Hours done:</strong> {fmtHrs(sum.done)}</div>
              <div><strong>Current hours remaining:</strong> {fmtHrs(sum.remaining)}</div>
              <div><strong>Employee requested timer hours:</strong> {fmtAdditionalHours(approveTask.reschedule_requested_additional_hours)}</div>
              <div><strong>Work time at request:</strong> {fmtRequestWorkBalance(approveTask, 'reschedule_remaining_hours_at_request')}</div>
              <div><strong>Timer after reschedule:</strong> {fmtRequestWorkBalance(approveTask, 'reschedule_remaining_hours_after_requested_extra')}</div>
              <div style={{ marginTop: 6 }}>
                <strong>Employee requested date:</strong> {String(approveTask.reschedule_requested_date || '—').slice(0, 10)}
              </div>
            </div>
            <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }} htmlFor="reschedule-approve-hours">
              Hours for the new timer
            </label>
            <input
              id="reschedule-approve-hours"
              type="number"
              min="0"
              step="0.25"
              value={additionalHours}
              onChange={(e) => setAdditionalHours(e.target.value)}
              style={{ width: '100%', marginBottom: 4 }}
            />
            <small style={{ display: 'block', marginBottom: 8, color: '#667085' }}>
              A positive value replaces the current remaining time; 0 keeps it.
            </small>
            <p style={{ fontSize: 12, margin: '0 0 10px', color: '#667085' }}>
              New timer after reschedule: {fmtHrs(preview?.total_remaining_hours)}
            </p>
            <p style={{
              fontSize: 13,
              fontWeight: 700,
              color: previewError || preview?.exceeds ? '#dc2626' : '#15803d',
              margin: '0 0 4px',
            }}>
              {!preview
                ? (previewError || 'Calculating target date impact…')
                : !preview.target_date
                  ? 'No current target date to compare.'
                  : preview.exceeds
                        ? 'Projected employee due exceeds the target date being checked. Choose a later date or approve with this understanding.'
                        : 'Projected employee due is within the target date being checked.'}
            </p>
            <p style={{
              fontSize: 12,
              color: preview?.exceeds ? '#dc2626' : '#667085',
              margin: '0 0 12px',
            }}>
              {preview ? `Projected employee due (new timer): ${fmtDateTime(preview.employee_work_due_at)}` : ''}
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 8 }}>
              <input type="checkbox" checked={changeTarget} onChange={(e) => setChangeTarget(e.target.checked)} />
              Change target date
            </label>
            <p style={{ fontSize: 12, margin: '-4px 0 8px', color: '#667085' }}>
              Leave unchecked to use the employee-requested date.
            </p>
            {changeTarget && (
              <div style={{ marginBottom: 10 }}>
                <label style={{ display: 'block', fontSize: 13, marginBottom: 4 }} htmlFor="reschedule-approve-date">
                  New target date
                </label>
                <input
                  id="reschedule-approve-date"
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  style={{ width: '100%' }}
                />
                <small style={{ color: '#667085' }}>
                  Choose a date only. The target time is set to the end of the workday automatically.
                </small>
              </div>
            )}
            {formMsg && <p style={{ color: '#b91c1c', fontSize: 13 }}>{formMsg}</p>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button type="button" className="ghost" onClick={() => setApproveTask(null)}>Cancel</button>
              <button type="button" disabled={busyId === approveTask.id} onClick={confirmApprove}>
                Confirm approve
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
