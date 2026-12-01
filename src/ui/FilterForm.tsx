/**
 * Filter form. Stretch preference and acceptable gap shapes feed the
 * ranker; available sizes and centre length trim the ranked rows
 * afterwards. Rendered inside the Filters popup, which holds the draft
 * values until the user clicks Apply.
 */

import type { GapShape, StretchClass } from '../scoring/types.ts';

interface FilterFormProps {
  stretchPreference: StretchClass | 'any';
  onStretchPreferenceChange: (pref: StretchClass | 'any') => void;
  acceptableGapShapes: GapShape[];
  onAcceptableGapShapesChange: (shapes: GapShape[]) => void;
  centreLengthRange: [number, number];
  onCentreLengthRangeChange: (range: [number, number]) => void;
  centreLengthMin: number;
  centreLengthMax: number;
  onlyAvailableSizes: boolean;
  onOnlyAvailableSizesChange: (value: boolean) => void;
}

const GAP_SHAPE_OPTIONS: {
  value: GapShape;
  glyph: string;
  label: string;
  helper: string;
}[] = [
  {
    value: 'curved',
    glyph: ')(',
    label: 'Curved',
    helper:
      'Smoothly curving gap that pinches at the waist and opens toward the rib & hip. The natural corsetry default.',
  },
  {
    value: 'straight',
    glyph: '||',
    label: 'Parallel',
    helper:
      'Uniform ~2" gap top to bottom. Needs a corset whose spring profile matches your silhouette.',
  },
  {
    value: 'slant-hip',
    glyph: '/\\',
    label: 'Slanted — wider at hip',
    helper:
      'Straight-line gap that grows toward the hip. Closer (or closed) at the rib, wider at the hip.',
  },
  {
    value: 'slant-rib',
    glyph: '\\/',
    label: 'Slanted — wider at rib',
    helper:
      'Straight-line gap that grows toward the rib. Wider at the rib, closer (or closed) at the hip.',
  },
  {
    value: 'closed',
    glyph: '|',
    label: 'Fully closed',
    helper:
      'No gap at any position. Most restrictive — typically only bespoke corsets qualify.',
  },
];

export function FilterForm({
  stretchPreference,
  onStretchPreferenceChange,
  acceptableGapShapes,
  onAcceptableGapShapesChange,
  centreLengthRange,
  onCentreLengthRangeChange,
  centreLengthMin,
  centreLengthMax,
  onlyAvailableSizes,
  onOnlyAvailableSizesChange,
}: FilterFormProps) {
  const [minLen, maxLen] = centreLengthRange;
  const setMinLen = (raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    onCentreLengthRangeChange([Math.min(n, maxLen), maxLen]);
  };
  const setMaxLen = (raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    onCentreLengthRangeChange([minLen, Math.max(n, minLen)]);
  };
  const lengthFilterActive =
    minLen > centreLengthMin || maxLen < centreLengthMax;
  const resetLengthFilter = () =>
    onCentreLengthRangeChange([centreLengthMin, centreLengthMax]);
  const acceptableSet = new Set(acceptableGapShapes);
  const toggleGapShape = (shape: GapShape, checked: boolean) => {
    if (checked) {
      if (acceptableSet.has(shape)) return;
      // Preserve the canonical order (curved, straight, closed) regardless
      // of the order the user checks the boxes in.
      const next = GAP_SHAPE_OPTIONS
        .map((o) => o.value)
        .filter((s) => acceptableSet.has(s) || s === shape);
      onAcceptableGapShapesChange(next);
    } else {
      // Never let the user leave zero shapes checked — an empty set would
      // wipe out the ranking. The last checked box acts as a floor.
      if (acceptableGapShapes.length <= 1) return;
      onAcceptableGapShapesChange(acceptableGapShapes.filter((s) => s !== shape));
    }
  };
  const onlyOneChecked = acceptableGapShapes.length === 1;

  return (
    <div className="settings-form">
      <label className="field">
        <span>Stretch preference</span>
        <select
          value={stretchPreference}
          onChange={(e) => onStretchPreferenceChange(e.target.value as StretchClass | 'any')}
        >
          <option value="any">Any (all variants)</option>
          <option value="low">Firm — cotton, satin, brocade, PVC</option>
          <option value="medium">Semi-stretch — hybrid mesh + fabric</option>
          <option value="high">Stretchy — mesh-dominant</option>
        </select>
        <span className="helper">Filter corsets by the material's stretch behavior.</span>
      </label>

      <label className="field field-checkbox availability-checkbox">
        <input
          type="checkbox"
          checked={onlyAvailableSizes}
          onChange={(e) => onOnlyAvailableSizesChange(e.target.checked)}
        />
        <span>
          <strong>Only show available sizes</strong>
          {' — '}
          hides rows and color variants where the row's size isn't
          currently offered.
        </span>
      </label>

      <fieldset className="form-group centre-length-fieldset">
        <legend>
          Centre length
          {lengthFilterActive && (
            <button
              type="button"
              className="reset-length-btn"
              onClick={resetLengthFilter}
            >
              reset
            </button>
          )}
        </legend>
        <span className="helper">
          Front length of the corset (top of busk to bottom). Filter to
          lengths that suit your torso — corsets with unknown length are
          always shown.
        </span>
        <div className="dual-range-summary">
          <strong>{minLen}"</strong> – <strong>{maxLen}"</strong>
        </div>
        <div
          className="dual-range"
          style={{
            // CSS custom properties drive the .dual-range-fill position
            // (the coloured segment between the two thumbs) so it moves
            // in lockstep with the thumbs without extra JS.
            ['--low-pct' as string]:
              `${((minLen - centreLengthMin) / (centreLengthMax - centreLengthMin)) * 100}%`,
            ['--high-pct' as string]:
              `${((maxLen - centreLengthMin) / (centreLengthMax - centreLengthMin)) * 100}%`,
          }}
        >
          <div className="dual-range-track" aria-hidden="true" />
          <div className="dual-range-fill" aria-hidden="true" />
          <input
            type="range"
            className="dual-range-input dual-range-input-min"
            aria-label="Minimum centre length in inches"
            min={centreLengthMin}
            max={centreLengthMax}
            step="0.5"
            value={minLen}
            onChange={(e) => setMinLen(e.target.value)}
          />
          <input
            type="range"
            className="dual-range-input dual-range-input-max"
            aria-label="Maximum centre length in inches"
            min={centreLengthMin}
            max={centreLengthMax}
            step="0.5"
            value={maxLen}
            onChange={(e) => setMaxLen(e.target.value)}
          />
        </div>
        <div className="dual-range-bounds">
          <span>{centreLengthMin}"</span>
          <span>{centreLengthMax}"</span>
        </div>
      </fieldset>

      <fieldset className="form-group gap-shape-fieldset">
        <legend>Acceptable lacing gap shapes</legend>
        <span className="helper">
          Check every gap shape you'd be happy wearing. Each corset gets
          scored under all of them and ranked by whichever produces its best
          fit — so leaving all three checked ranks the widest set of
          candidates; unchecking a shape hides fits that only work under it.
          Reverse gaps <em>()</em> (waist wider than rib/hip) are always
          penalized regardless.
        </span>
        {GAP_SHAPE_OPTIONS.map((opt) => {
          const checked = acceptableSet.has(opt.value);
          // Disable unchecking the last remaining box: an empty set would
          // produce an empty ranking with no user feedback about why.
          const disabled = checked && onlyOneChecked;
          return (
            <label key={opt.value} className="field field-checkbox">
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(e) => toggleGapShape(opt.value, e.target.checked)}
              />
              <span>
                <strong>
                  {opt.glyph} {opt.label}
                </strong>
                {' — '}
                {opt.helper}
              </span>
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}
