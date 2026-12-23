import React from 'react';

export function StatusBadge({ status, escalated = false }) {
  if (escalated || status === 'urgent_stopped') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-danger-line bg-danger-soft px-2.5 text-[11.5px] font-medium text-danger">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Urgent stopped
      </span>
    );
  }
  if (status === 'approved') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-success-line bg-success-soft px-2.5 text-[11.5px] font-medium text-success">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Approved
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-danger-line bg-danger-soft px-2.5 text-[11.5px] font-medium text-danger">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Rejected
      </span>
    );
  }
  if (status === 'pending_confirmation') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-warn-line bg-warn-soft px-2.5 text-[11.5px] font-medium text-warn">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Awaiting confirmation
      </span>
    );
  }
  if (status === 'submitted_for_review') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-warn-line bg-warn-soft px-2.5 text-[11.5px] font-medium text-warn">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Sent to clinic
      </span>
    );
  }
  if (status === 'reviewed') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-success-line bg-success-soft px-2.5 text-[11.5px] font-medium text-success">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Reviewed
      </span>
    );
  }
  if (status === 'needs_clarification') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-danger-line bg-danger-soft px-2.5 text-[11.5px] font-medium text-danger">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Needs clarification
      </span>
    );
  }
  if (status === 'awaiting_review' || status === 'pending_review') {
    return (
      <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-warn-line bg-warn-soft px-2.5 text-[11.5px] font-medium text-warn">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        Pending review
      </span>
    );
  }
  return (
    <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-subtle px-2.5 text-[11.5px] font-medium text-ink-secondary">
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status || 'In progress'}
    </span>
  );
}
