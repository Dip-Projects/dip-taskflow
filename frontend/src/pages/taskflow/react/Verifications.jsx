import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import { openVerifyRatingModal } from '../ratingModal';
import './tfReact.css';

export default function Verifications() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/tasks/verifications');
      setRows(Array.isArray(data) ? data : data.tasks || []);
    } catch (e) {
      setError(e.message || 'Failed to load verifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const act = async (id, action) => {
    setBusyId(id);
    try {
      await api(`/tasks/${id}/${action}`, { method: 'PATCH', body: '{}' });
      await load();
    } catch (e) {
      alert(e.message || 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const verificationLeavePause = (task) => {
    if (!task.verification_started_at) return null;
    const now = new Date();
    const events = Array.isArray(task.task_events) ? task.task_events : [];
    const startedAt = task.verification_started_at;
    const holds = events.filter((event) =>
      event?.action === 'verification_leave_hold'
      && event.at
      && event.resume_at
      && (!startedAt || new Date(event.at) >= new Date(startedAt))
      && new Date(event.at) <= now
      && now < new Date(event.resume_at)
    );
    const hold = holds[holds.length - 1];
    if (!hold) return null;
    const cancelled = events.some((event) =>
      event?.action === 'verification_leave_cancelled'
      && String(event.leave_id) === String(hold.leave_id)
      && new Date(event.at) > new Date(hold.at)
      && new Date(event.at) <= now
    );
    if (cancelled) return null;
    return new Date(hold.resume_at).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  };

  // Verify now needs a mandatory rating + feedback.
  const verify = async (t) => {
    const review = await openVerifyRatingModal({
      description: t.description,
      assignee: t.assigned_to_user?.full_name,
      project: t.project?.name,
    });
    if (!review) return;
    setBusyId(t.id);
    try {
      const res = await api(`/tasks/${t.id}/verify`, { method: 'PATCH', body: review });
      if (review.send_whatsapp && !res?._feedbackWhatsapp?.ok) {
        const reason = res?._feedbackWhatsapp?.error || res?._feedbackWhatsapp?.reason;
        alert(reason
          ? `Task verified, but WhatsApp feedback was not delivered: ${reason}`
          : 'Task verified. WhatsApp feedback was not delivered.');
      }
      await load();
    } catch (e) {
      alert(e.message || 'Verify failed');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <div className="tfr-empty">Loading verifications…</div>;
  if (error) return <div className="tfr-error">{error}</div>;
  if (!rows.length) return <div className="tfr-empty">Nothing pending verification.</div>;

  return (
    <div className="tfr-list">
      {rows.map((t) => {
        const pausedUntil = verificationLeavePause(t);
        return (
          <article key={t.id} className="tfr-card">
            <div className="tfr-card-top">
              <span className="tfr-pill mid">{t.verification_status || t.status || 'Pending'}</span>
              <span className="tfr-meta">Due {t.target_date || '—'}</span>
            </div>
            <h3>{t.description || 'Task'}</h3>
            <p className="tfr-sub">
              {t.assigned_to_user?.full_name || '—'} · {t.project?.name || '—'}
            </p>
            {pausedUntil && (
              <p className="tfr-sub">
                Verification timer paused for approved leave until {pausedUntil}; it will resume automatically.
              </p>
            )}
            <div className="tfr-actions">
              {!(t.verification_started_at || t.verification_started_by) && (
                <button type="button" disabled={busyId === t.id} onClick={() => act(t.id, 'start-verification')}>
                  Start
                </button>
              )}
              <button type="button" disabled={busyId === t.id} onClick={() => verify(t)}>
                Verify
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
