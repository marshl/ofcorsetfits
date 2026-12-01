/**
 * Top-level app: loads the catalog (statically imported), holds the body,
 * preference and filter state, and renders the ranked list. Measurements
 * and filters are edited in popups opened from the toolbar; each popup
 * works on a draft copy and only touches the real state on Save / Apply.
 *
 * MVP scope: no scoring-config sliders yet — that's the playground layer,
 * coming after the basic ranking works in-browser. Default scoring config
 * is used for all rankings.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import mysticCityJson from '../../catalog/mystic-city.json';
import timelessTrendsJson from '../../catalog/timeless-trends.json';
import type {
  Body,
  Catalog,
  Corset,
  GapShape,
  RankedResult,
  StretchClass,
} from '../scoring/types.ts';
import { defaultScoringConfig, rank } from '../scoring/index.ts';
import { FilterForm } from './FilterForm.tsx';
import { MeasurementForm } from './MeasurementForm.tsx';
import { RankedList, rowKey } from './RankedList.tsx';
import { ResultsTour } from './ResultsTour.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { Tour } from './Tour.tsx';
import {
  loadAcceptableGapShapes,
  loadBody,
  loadCentreLengthRange,
  loadOnlyAvailableSizes,
  loadReduction,
  loadResultsTourShown,
  loadShowAdvanced,
  loadStretchPreference,
  loadTourShown,
  saveAcceptableGapShapes,
  saveBody,
  saveCentreLengthRange,
  saveOnlyAvailableSizes,
  saveReduction,
  saveResultsTourShown,
  saveShowAdvanced,
  saveStretchPreference,
  saveTourShown,
} from './persist.ts';

const ALL_GAP_SHAPES: GapShape[] = [
  'curved',
  'straight',
  'slant-hip',
  'slant-rib',
  'closed',
];

/**
 * Merge two vendor catalogs into one combined catalog that the ranker
 * consumes. Stamps each corset with the source `brand` + `brand_url` so
 * the UI can label rows and generate per-vendor buy links (already carried
 * on each variant's `url`).
 *
 * `brand_waist_slack_by_stretch_class_in` is taken from the FIRST catalog
 * (MCC's). This is a small correctness hazard — TT's mesh behaviour may
 * differ from MCC's — but the values are close and both vendors' catalogs
 * are structural-fabric-heavy, so the drift is small. If it starts to
 * matter, the fix is to move slack from catalog-level to corset-level.
 */
function mergeCatalogs(mystic: Catalog, tt: Catalog): Catalog {
  const stampBrand = (source: Catalog): Corset[] =>
    source.corsets.map((c) => ({
      ...c,
      brand: source.brand,
      brand_url: source.brand_url,
    }));
  return {
    ...mystic,
    brand: `${mystic.brand} + ${tt.brand}`,
    brand_url: mystic.brand_url,
    generated_at_iso: mystic.generated_at_iso >= tt.generated_at_iso
      ? mystic.generated_at_iso
      : tt.generated_at_iso,
    sources: { ...mystic.sources, ...tt.sources },
    corsets: [...stampBrand(mystic), ...stampBrand(tt)],
  };
}

const catalog = mergeCatalogs(
  mysticCityJson as unknown as Catalog,
  timelessTrendsJson as unknown as Catalog,
);

/**
 * Catalog centre-length bounds, computed at module load. Corsets with a
 * null `body_length_in` don't participate in the min/max (unknowns
 * shouldn't compress the slider range) and get a bypass in the filter.
 * Rounded outward to the nearest 0.5" so the slider bounds land on
 * whole ticks.
 */
const catalogLengths = catalog.corsets
  .map((c) => c.body_length_in)
  .filter((n): n is number => n !== null);
const CATALOG_MIN_LEN = catalogLengths.length
  ? Math.floor(Math.min(...catalogLengths) * 2) / 2
  : 4;
const CATALOG_MAX_LEN = catalogLengths.length
  ? Math.ceil(Math.max(...catalogLengths) * 2) / 2
  : 16;

function clampLength(n: number): number {
  return Math.max(CATALOG_MIN_LEN, Math.min(CATALOG_MAX_LEN, n));
}

const DEFAULT_BODY: Body = {
  natural_waist_in: 28,
  underbust: { circumference_in: 32, position_in: -5 },
  upper_hip: { circumference_in: 34, position_in: 4 },
  iliac: { circumference_in: 38, position_in: 7 },
};

/**
 * First-visit body: just a waist. The tour is going to walk the user
 * through filling in every other measurement, so we don't want the form
 * pre-populated with example numbers they'd have to overwrite. Anyone
 * skipping the tour without entering measurements is opting into a
 * waist-only ranking — which is still meaningful.
 */
const FIRST_VISIT_BODY: Body = {
  natural_waist_in: 28,
};

interface MeasurementSettings {
  body: Body;
  desiredReduction: number;
}

interface FilterSettings {
  stretchPreference: StretchClass | 'any';
  acceptableGapShapes: GapShape[];
  centreLengthRange: [number, number];
  onlyAvailableSizes: boolean;
}

function rankCatalog(
  body: Body,
  desiredReduction: number,
  stretchPreference: StretchClass | 'any',
  acceptableGapShapes: GapShape[],
): RankedResult[] {
  const config = defaultScoringConfig(catalog);
  config.stretch_preference = stretchPreference;
  config.desired_reduction_in = desiredReduction;
  config.acceptable_gap_shapes = acceptableGapShapes;
  return rank(body, catalog, config);
}

/**
 * Post-rank filters applied in sequence:
 *
 * 1. Centre-length range. Skips entirely when sliders are at catalog
 *    bounds. Corsets with null length always pass — unknown lengths
 *    shouldn't be excluded by a length filter.
 *
 * 2. Only-available-sizes. When on, each row's variant_group.variants
 *    is filtered to just the SKUs that actually offer the row's
 *    best.waist_size_in. Rows left with zero buyable variants drop
 *    out. The ranker is left untouched; this is a display-layer trim.
 */
function filterResults(
  results: RankedResult[],
  centreLengthRange: [number, number],
  onlyAvailableSizes: boolean,
): RankedResult[] {
  let rows = results;

  const [minL, maxL] = centreLengthRange;
  if (isLengthFilterActive(centreLengthRange)) {
    rows = rows.filter((r) => {
      const len = r.corset.body_length_in;
      if (len === null) return true;
      return len >= minL && len <= maxL;
    });
  }

  if (onlyAvailableSizes) {
    rows = rows.flatMap((r) => {
      const size = r.best.waist_size_in;
      const buyable = r.variant_group.variants.filter((v) =>
        v.waist_sizes_in.includes(size),
      );
      if (buyable.length === 0) return [];
      if (buyable.length === r.variant_group.variants.length) return [r];
      return [{
        ...r,
        variant_group: { ...r.variant_group, variants: buyable },
      }];
    });
  }

  return rows;
}

function isLengthFilterActive([minL, maxL]: [number, number]): boolean {
  return minL > CATALOG_MIN_LEN || maxL < CATALOG_MAX_LEN;
}

function measurementSummary({ body, desiredReduction }: MeasurementSettings): string {
  // The waist is always set, so it always counts.
  const entered = 1 + (['underbust', 'upper_hip', 'iliac'] as const).filter(
    (k) => body[k] !== undefined,
  ).length;
  return (
    `${body.natural_waist_in}" waist · ${desiredReduction}" reduction · ` +
    `${entered} of 4 measurements`
  );
}

function activeFilterCount(f: FilterSettings): number {
  let n = 0;
  if (f.stretchPreference !== 'any') n++;
  if (f.acceptableGapShapes.length < ALL_GAP_SHAPES.length) n++;
  if (isLengthFilterActive(f.centreLengthRange)) n++;
  if (f.onlyAvailableSizes) n++;
  return n;
}

export function App() {
  const [body, setBody] = useState<Body>(() => {
    const saved = loadBody();
    if (saved) return saved;
    return loadTourShown() ? DEFAULT_BODY : FIRST_VISIT_BODY;
  });
  const [stretchPreference, setStretchPreference] = useState<StretchClass | 'any'>(
    () => loadStretchPreference() ?? 'any',
  );
  const [desiredReduction, setDesiredReduction] = useState<number>(
    () => loadReduction() ?? 2,
  );
  const [acceptableGapShapes, setAcceptableGapShapes] = useState<GapShape[]>(
    () => loadAcceptableGapShapes() ?? ALL_GAP_SHAPES,
  );
  const [showAdvanced, setShowAdvanced] = useState<boolean>(
    () => loadShowAdvanced() ?? false,
  );
  const [centreLengthRange, setCentreLengthRange] = useState<[number, number]>(() => {
    const saved = loadCentreLengthRange();
    if (saved) return [clampLength(saved[0]), clampLength(saved[1])];
    return [CATALOG_MIN_LEN, CATALOG_MAX_LEN];
  });
  useEffect(() => {
    saveCentreLengthRange(centreLengthRange);
  }, [centreLengthRange]);

  const [onlyAvailableSizes, setOnlyAvailableSizes] = useState<boolean>(
    () => loadOnlyAvailableSizes() ?? true,
  );
  useEffect(() => {
    saveOnlyAvailableSizes(onlyAvailableSizes);
  }, [onlyAvailableSizes]);

  const [tourOpen, setTourOpen] = useState<boolean>(() => !loadTourShown());
  const [resultsTourOpen, setResultsTourOpen] = useState<boolean>(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  /**
   * Main tour close. `completed=true` means the user clicked "Get
   * started" on the last step — that's the only path that auto-chains
   * to the results tour on first visit. Skip / X / Esc / backdrop
   * (completed=false) just marks the tour shown and stops there.
   */
  const closeTour = (completed: boolean) => {
    setTourOpen(false);
    saveTourShown(true);
    if (completed && !loadResultsTourShown()) {
      setResultsTourOpen(true);
    }
  };

  const closeResultsTour = () => {
    setResultsTourOpen(false);
    saveResultsTourShown(true);
  };

  /**
   * Freeze the ranking inputs while the tour is open, so the results
   * panel behind the modal doesn't flicker on every keystroke. When the
   * tour opens we take a snapshot of the current inputs; the ranker
   * uses that snapshot until the tour closes, at which point the
   * snapshot is cleared and ranking resumes on live values.
   *
   * A ref carries the live values into the open-transition effect
   * without listing them as effect deps — we deliberately DON'T want
   * mid-tour edits to re-snapshot.
   */
  interface RankInputs {
    body: Body;
    stretchPreference: StretchClass | 'any';
    desiredReduction: number;
    acceptableGapShapes: GapShape[];
  }
  const liveInputsRef = useRef<RankInputs>({
    body,
    stretchPreference,
    desiredReduction,
    acceptableGapShapes,
  });
  liveInputsRef.current = {
    body,
    stretchPreference,
    desiredReduction,
    acceptableGapShapes,
  };
  const [frozenInputs, setFrozenInputs] = useState<RankInputs | null>(null);
  useEffect(() => {
    if (tourOpen) {
      setFrozenInputs(liveInputsRef.current);
    } else {
      setFrozenInputs(null);
    }
  }, [tourOpen]);

  const rankBody = frozenInputs?.body ?? body;
  const rankStretch = frozenInputs?.stretchPreference ?? stretchPreference;
  const rankReduction = frozenInputs?.desiredReduction ?? desiredReduction;
  const rankShapes = frozenInputs?.acceptableGapShapes ?? acceptableGapShapes;

  useEffect(() => {
    saveBody(body);
  }, [body]);

  useEffect(() => {
    saveStretchPreference(stretchPreference);
  }, [stretchPreference]);

  useEffect(() => {
    saveReduction(desiredReduction);
  }, [desiredReduction]);

  useEffect(() => {
    saveAcceptableGapShapes(acceptableGapShapes);
  }, [acceptableGapShapes]);

  useEffect(() => {
    saveShowAdvanced(showAdvanced);
  }, [showAdvanced]);

  const results = useMemo(
    () => rankCatalog(rankBody, rankReduction, rankStretch, rankShapes),
    [rankBody, rankStretch, rankReduction, rankShapes],
  );

  const filteredResults = useMemo(
    () => filterResults(results, centreLengthRange, onlyAvailableSizes),
    [results, centreLengthRange, onlyAvailableSizes],
  );

  /**
   * Popup drafts. null means the popup is closed. Opening copies the live
   * values in; Save / Apply copies them back out, Cancel just drops them.
   */
  const [measurementsDraft, setMeasurementsDraft] =
    useState<MeasurementSettings | null>(null);
  const [filtersDraft, setFiltersDraft] = useState<FilterSettings | null>(null);

  const currentMeasurements: MeasurementSettings = { body, desiredReduction };
  const currentFilters: FilterSettings = {
    stretchPreference,
    acceptableGapShapes,
    centreLengthRange,
    onlyAvailableSizes,
  };

  const saveMeasurements = () => {
    if (!measurementsDraft) return;
    setBody(measurementsDraft.body);
    setDesiredReduction(measurementsDraft.desiredReduction);
    setMeasurementsDraft(null);
  };

  const applyFilters = () => {
    if (!filtersDraft) return;
    setStretchPreference(filtersDraft.stretchPreference);
    setAcceptableGapShapes(filtersDraft.acceptableGapShapes);
    setCentreLengthRange(filtersDraft.centreLengthRange);
    setOnlyAvailableSizes(filtersDraft.onlyAvailableSizes);
    setFiltersDraft(null);
  };

  const cancelMeasurements = useCallback(() => setMeasurementsDraft(null), []);
  const cancelFilters = useCallback(() => setFiltersDraft(null), []);

  // How many rows the draft filters would leave, shown in the Filters
  // popup so the user can see the effect before applying.
  const draftMatchCount = useMemo(() => {
    if (!filtersDraft) return null;
    const ranked = rankCatalog(
      body,
      desiredReduction,
      filtersDraft.stretchPreference,
      filtersDraft.acceptableGapShapes,
    );
    return filterResults(
      ranked,
      filtersDraft.centreLengthRange,
      filtersDraft.onlyAvailableSizes,
    ).length;
  }, [filtersDraft, body, desiredReduction]);

  const firstRowKey =
    filteredResults.length > 0 ? rowKey(filteredResults[0]) : null;

  return (
    <div className="app">
      <header className="app-header">
        <h1>OfCorsetFits</h1>
        <p className="tagline">
          Ranked Mystic City and Timeless Trends corsets by fit against your
          anatomical measurements.
        </p>
        <p className="meta">
          Catalog: {catalog.corsets.length} silhouettes ·{' '}
          {catalog.corsets.reduce((n, c) => n + c.variants.length, 0)} variants ·
          generated {catalog.generated_at_iso.slice(0, 10)}
          {' · '}
          <button
            type="button"
            className="tour-link-btn"
            onClick={() => setTourOpen(true)}
          >
            Take the tour
          </button>
          {' · '}
          <button
            type="button"
            className="tour-link-btn"
            onClick={() => setResultsTourOpen(true)}
          >
            Explain the results
          </button>
        </p>
        <div className="app-toolbar">
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => setMeasurementsDraft(currentMeasurements)}
          >
            <span className="toolbar-btn-label">Measurements</span>
            <span className="toolbar-btn-summary">
              {measurementSummary(currentMeasurements)}
            </span>
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => setFiltersDraft(currentFilters)}
          >
            <span className="toolbar-btn-label">Filters</span>
            <span className="toolbar-btn-summary">
              {activeFilterCount(currentFilters)} active
            </span>
          </button>
        </div>
      </header>
      <Tour
        open={tourOpen}
        onClose={closeTour}
        body={body}
        onBodyChange={setBody}
        stretchPreference={stretchPreference}
        onStretchPreferenceChange={setStretchPreference}
        desiredReduction={desiredReduction}
        onDesiredReductionChange={setDesiredReduction}
        acceptableGapShapes={acceptableGapShapes}
        onAcceptableGapShapesChange={setAcceptableGapShapes}
      />
      <ResultsTour
        open={resultsTourOpen}
        onClose={closeResultsTour}
        firstRowKey={firstRowKey}
        onExpandedKeyChange={setExpandedKey}
      />
      <SettingsDialog
        open={measurementsDraft !== null}
        title="Your measurements"
        saveLabel="Save"
        onSave={saveMeasurements}
        onCancel={cancelMeasurements}
      >
        {measurementsDraft && (
          <MeasurementForm
            body={measurementsDraft.body}
            onBodyChange={(b) =>
              setMeasurementsDraft({ ...measurementsDraft, body: b })}
            desiredReduction={measurementsDraft.desiredReduction}
            onDesiredReductionChange={(r) =>
              setMeasurementsDraft({ ...measurementsDraft, desiredReduction: r })}
          />
        )}
      </SettingsDialog>
      <SettingsDialog
        open={filtersDraft !== null}
        title="Filters"
        saveLabel="Apply"
        onSave={applyFilters}
        onCancel={cancelFilters}
        footerNote={
          draftMatchCount !== null &&
          `${draftMatchCount} ${draftMatchCount === 1 ? 'result matches' : 'results match'}`
        }
      >
        {filtersDraft && (
          <FilterForm
            stretchPreference={filtersDraft.stretchPreference}
            onStretchPreferenceChange={(v) =>
              setFiltersDraft({ ...filtersDraft, stretchPreference: v })}
            acceptableGapShapes={filtersDraft.acceptableGapShapes}
            onAcceptableGapShapesChange={(v) =>
              setFiltersDraft({ ...filtersDraft, acceptableGapShapes: v })}
            centreLengthRange={filtersDraft.centreLengthRange}
            onCentreLengthRangeChange={(v) =>
              setFiltersDraft({ ...filtersDraft, centreLengthRange: v })}
            centreLengthMin={CATALOG_MIN_LEN}
            centreLengthMax={CATALOG_MAX_LEN}
            onlyAvailableSizes={filtersDraft.onlyAvailableSizes}
            onOnlyAvailableSizesChange={(v) =>
              setFiltersDraft({ ...filtersDraft, onlyAvailableSizes: v })}
          />
        )}
      </SettingsDialog>
      <main className="app-main">
        <RankedList
          results={filteredResults}
          showAdvanced={showAdvanced}
          onShowAdvancedChange={setShowAdvanced}
          expandedKey={expandedKey}
          onExpandedKeyChange={setExpandedKey}
        />
      </main>
      <footer className="app-footer">
        <small>
          Data from mysticcitycorsets.com and timeless-trends.com. Fit
          rankings are computed from each vendor's published
          spring/geometry values plus your inputs — always check the
          product page for stock, exact color, and the vendor's own
          fitting notes before buying.
        </small>
      </footer>
    </div>
  );
}
