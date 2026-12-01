/**
 * Popup shell shared by the Measurements and Filters dialogs. The caller
 * owns the draft values; this just renders the backdrop, title, body and
 * a Cancel / Save footer. Escape, the × button and a backdrop click all
 * count as Cancel. Enter inside a form field counts as Save.
 */

import type { ReactNode } from 'react';
import { useEffect, useId } from 'react';

interface SettingsDialogProps {
  open: boolean;
  title: string;
  saveLabel: string;
  onSave: () => void;
  onCancel: () => void;
  /** Extra text on the left of the footer, e.g. a live match count. */
  footerNote?: ReactNode;
  children: ReactNode;
}

export function SettingsDialog({
  open,
  title,
  saveLabel,
  onSave,
  onCancel,
  footerNote,
  children,
}: SettingsDialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="help-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <form
        className="settings-modal"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <button
          type="button"
          className="help-modal-close"
          aria-label="Cancel"
          onClick={onCancel}
        >
          ×
        </button>
        <h3 id={titleId}>{title}</h3>
        <div className="settings-modal-body">{children}</div>
        <div className="settings-modal-footer">
          <span className="settings-modal-note">{footerNote}</span>
          <div className="tour-buttons-right">
            <button
              type="button"
              className="tour-btn tour-btn-back"
              onClick={onCancel}
            >
              Cancel
            </button>
            <button type="submit" className="tour-btn tour-btn-next">
              {saveLabel}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
