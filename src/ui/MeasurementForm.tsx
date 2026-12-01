/**
 * Measurement form. Collects the user's body measurements and desired
 * waist reduction. Rendered inside the Measurements popup, which holds the
 * draft values until the user clicks Save. Positions are signed relative
 * to the natural waist (positive = below).
 *
 * Natural waist is the only required field. All other measurements are
 * optional — the scoring engine handles missing anchors by returning
 * `null` for that position's user circumference (excluded from the
 * penalty rather than treated as a perfect match).
 */

import type { Body } from '../scoring/types.ts';

interface MeasurementFormProps {
  body: Body;
  onBodyChange: (body: Body) => void;
  desiredReduction: number;
  onDesiredReductionChange: (reduction: number) => void;
}

type MeasurementKey = 'underbust' | 'upper_hip' | 'iliac';
type Direction = 'above' | 'below';

const MEASUREMENT_LABELS: Record<MeasurementKey, { display: string; helper: string; direction: Direction }> = {
  underbust: {
    display: 'Underbust',
    direction: 'above',
    helper: 'Just under the ribcage.',
  },
  upper_hip: {
    display: 'Upper hip',
    direction: 'below',
    helper: 'Where the hip curve starts (~2" below waist).',
  },
  iliac: {
    display: 'Iliac',
    direction: 'below',
    helper: 'Top of the hip bones (widest of the lower torso).',
  },
};

/**
 * Underbust positions are stored INTERNALLY as negative (position -5 = 5"
 * above waist), matching the corset schema's signed convention. But the UI
 * shows positive numbers per user request — the "above/below waist" text on
 * the label carries the direction instead of the sign. These helpers
 * translate between the internal signed value and the displayed unsigned one.
 */
function toDisplayPosition(direction: Direction, signedPosition: number): number {
  return direction === 'above' ? -signedPosition : signedPosition;
}

function toSignedPosition(direction: Direction, displayPosition: number): number {
  return direction === 'above' ? -displayPosition : displayPosition;
}

function toNumber(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function MeasurementForm({
  body,
  onBodyChange,
  desiredReduction,
  onDesiredReductionChange,
}: MeasurementFormProps) {
  const setWaist = (raw: string) => {
    const n = toNumber(raw);
    if (n !== null) onBodyChange({ ...body, natural_waist_in: n });
  };

  const setReduction = (raw: string) => {
    const n = toNumber(raw);
    if (n !== null && n >= 0) onDesiredReductionChange(n);
  };
  const targetWaist = body.natural_waist_in - desiredReduction;

  const setMeasurementField = (
    key: MeasurementKey,
    field: 'circumference_in' | 'position_in',
    raw: string,
  ) => {
    const n = toNumber(raw);
    const current = body[key];
    if (n === null) {
      // Empty — if the OTHER field also empty, clear the whole measurement.
      const other = field === 'circumference_in' ? current?.position_in : current?.circumference_in;
      if (other === undefined) {
        const next = { ...body };
        delete next[key];
        onBodyChange(next);
      } else {
        // Partial data — keep what's set, drop this one field.
        const partial = { ...(current ?? {}) } as { circumference_in?: number; position_in?: number };
        delete partial[field];
        // We can't leave a measurement half-set in the strict Body type, so remove it.
        const next = { ...body };
        delete next[key];
        onBodyChange(next);
      }
      return;
    }
    // Fill the value; if the other field is missing, use a reasonable default
    // rather than dropping the input.
    const other = field === 'circumference_in' ? current?.position_in : current?.circumference_in;
    const defaultPosition: Record<MeasurementKey, number> = {
      underbust: -5,
      upper_hip: 4,
      iliac: 7,
    };
    const nextMeasurement = field === 'circumference_in'
      ? { circumference_in: n, position_in: other ?? defaultPosition[key] }
      : { circumference_in: other ?? 32, position_in: n };
    onBodyChange({ ...body, [key]: nextMeasurement });
  };

  return (
    <div className="settings-form">
      <label className="field field-required">
        <span>Natural waist (inches) *</span>
        <input
          type="number"
          step="0.5"
          min="10"
          max="80"
          value={body.natural_waist_in}
          onChange={(e) => setWaist(e.target.value)}
          required
        />
        <span className="helper">The narrowest circumference of your torso.</span>
      </label>

      <label className="field">
        <span>Desired reduction (inches)</span>
        <input
          type="number"
          step="0.5"
          min="0"
          max="12"
          value={desiredReduction}
          onChange={(e) => setReduction(e.target.value)}
        />
        <span className="helper">
          How much smaller you want your waist to look when the corset is worn.
          Comfortable daily wear ≈ 2". Tightlacing ≈ 4-6".
          Target waist = <strong>{targetWaist.toFixed(1)}"</strong>.
        </span>
      </label>

      {(['underbust', 'upper_hip', 'iliac'] as const).map((key) => {
        const current = body[key];
        const info = MEASUREMENT_LABELS[key];
        const displayPosition =
          current?.position_in !== undefined
            ? toDisplayPosition(info.direction, current.position_in)
            : '';
        const positionLabel = `Position (${info.direction} waist)`;
        return (
          <fieldset key={key} className="form-group">
            <legend>{info.display}</legend>
            <label className="field">
              <span>Circumference (in)</span>
              <input
                type="number"
                step="0.5"
                min="10"
                max="80"
                value={current?.circumference_in ?? ''}
                onChange={(e) => setMeasurementField(key, 'circumference_in', e.target.value)}
              />
            </label>
            <label className="field">
              <span>{positionLabel}</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="15"
                value={displayPosition}
                onChange={(e) => {
                  const n = toNumber(e.target.value);
                  if (n === null) {
                    setMeasurementField(key, 'position_in', '');
                  } else {
                    setMeasurementField(
                      key,
                      'position_in',
                      String(toSignedPosition(info.direction, n)),
                    );
                  }
                }}
              />
            </label>
            <span className="helper">{info.helper}</span>
          </fieldset>
        );
      })}

    </div>
  );
}
