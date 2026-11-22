import * as React from 'react';
import { MinusIcon, PlusIcon, RotateCcwIcon } from 'lucide-react';
import { errorMessage } from '@/api/client';
import { useRunFusion } from '@/api/queries';
import type { VisitDetail } from '@/api/types';
import { AiTag, StatusChip } from '@/components/chips';
import { useAuthedImage } from '@/hooks/use-authed-image';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel } from '@/components/ui/collapsible-panel';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { visitToken } from '@/lib/doctor';
import {
  BLEND_DEFAULT,
  METRIC_KEYS,
  NO_PAN,
  ZOOM_MAX,
  ZOOM_MIN,
  blendShares,
  clampBlend,
  clampPan,
  formatFusionTime,
  formatMetric,
  fusedImagePath,
  fusionView,
  imageTransform,
  petOpacity,
  sourcePaths,
  zoomIn,
  zoomOut,
  type Pan,
} from '@/lib/fusion';
import { qk } from '@/lib/socket-invalidation';
import { cn } from '@/lib/utils';
import { Region } from './visit-parts';

// PRD §10.6 fusion viewer on the §11.3 review screen (Prompt 10):
//   row 1  MRI | PET | Fused   — three equal panels on one zoom/pan state
//   row 2  blend slider (0 = MRI only, 100 = PET only) beside a same-size live Blend
//          panel of the two originals (PET laid over the MRI with that opacity)
// plus the "visual aid only" label and a collapsible Technical details panel (§10.5).
// PENDING shows the originals and a waiting Fused panel; FAILED (E21) shows the originals,
// "Fusion unavailable" and "Try fusion again". NOT_APPLICABLE renders nothing (E22).

type View = { zoom: number; pan: Pan };

export function FusionViewer({ detail }: { detail: VisitDetail }) {
  const t = useStaffT();
  const { visit, fusionSources } = detail;
  const view = fusionView(visit.fusionStatus);
  const paths = sourcePaths(visit._id, fusionSources);
  const mri = useAuthedImage(paths.mri, view !== 'none');
  const pet = useAuthedImage(paths.pet, view !== 'none');
  // Keyed by run: a re-run never reuses an older run's cached image (Prompt 10 fixes).
  const runId = visit.fusion?.runId ?? null;
  const fused = useAuthedImage(
    fusedImagePath(visit._id, runId),
    view === 'ready',
    qk.fusionImage(visit._id, runId),
  );
  const [state, setState] = React.useState<View>({ zoom: ZOOM_MIN, pan: NO_PAN });
  const [blend, setBlend] = React.useState(BLEND_DEFAULT);
  const run = useRunFusion();
  const token = visitToken(visit);

  if (view === 'none') return null;

  const transform = imageTransform(state.zoom, state.pan);
  const setZoom = (zoom: number) => setState((s) => ({ zoom, pan: clampPan(s.pan, zoom) }));
  const shares = blendShares(blend);
  const blendLabel = t('doctor.fusion.blend.value', shares);

  function retry() {
    run.mutate(
      { visitId: visit._id, token },
      {
        onError: (err) =>
          toast({
            title: t('doctor.fusion.retryFailed'),
            description: errorMessage(err),
            tone: 'error',
          }),
      },
    );
  }

  const shared = {
    zoom: state.zoom,
    onPan: (pan: Pan) => setState((s) => ({ ...s, pan: clampPan(pan, s.zoom) })),
    pan: state.pan,
  };

  return (
    <Region
      title={t('doctor.fusion.title')}
      meta={
        <>
          <StatusChip kind="fusion" status={visit.fusionStatus} />
          <AiTag variant="verify" />
        </>
      }
      testId="fusion-viewer"
    >
      <div className="flex flex-col gap-3" data-state={view} data-zoom={state.zoom}>
        <p className="text-table font-semibold" data-testid="fusion-disclaimer">
          {t('doctor.fusion.disclaimer')}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground" id="fusion-zoom-label">
            {t('doctor.fusion.zoom.label')}
          </span>
          <div role="group" aria-labelledby="fusion-zoom-label" className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('doctor.fusion.zoom.out')}
              disabled={state.zoom <= ZOOM_MIN}
              onClick={() => setZoom(zoomOut(state.zoom))}
            >
              <MinusIcon strokeWidth={1.75} />
            </Button>
            <span
              className="w-12 text-center font-mono text-table tabular-nums"
              aria-live="polite"
              data-testid="fusion-zoom"
            >
              {t('doctor.fusion.zoom.value', { zoom: state.zoom })}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('doctor.fusion.zoom.in')}
              disabled={state.zoom >= ZOOM_MAX}
              onClick={() => setZoom(zoomIn(state.zoom))}
            >
              <PlusIcon strokeWidth={1.75} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={state.zoom === ZOOM_MIN}
              onClick={() => setState({ zoom: ZOOM_MIN, pan: NO_PAN })}
            >
              <RotateCcwIcon strokeWidth={1.75} />
              {t('doctor.fusion.zoom.reset')}
            </Button>
          </div>
          {state.zoom > ZOOM_MIN ? (
            <span className="text-xs text-muted-foreground">{t('doctor.fusion.zoom.hint')}</span>
          ) : null}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <Panel
            testId="fusion-panel-mri"
            label={t('doctor.fusion.panels.mri')}
            {...shared}
            state={paths.mri ? imageState(mri) : 'missing'}
          >
            {mri.data ? (
              <Img
                src={mri.data}
                alt={t('doctor.fusion.imageAlt.mri', { file: fusionSources?.mri.filename ?? '' })}
                transform={transform}
              />
            ) : null}
          </Panel>
          <Panel
            testId="fusion-panel-pet"
            label={t('doctor.fusion.panels.pet')}
            {...shared}
            state={paths.pet ? imageState(pet) : 'missing'}
          >
            {pet.data ? (
              <Img
                src={pet.data}
                alt={t('doctor.fusion.imageAlt.pet', { file: fusionSources?.pet.filename ?? '' })}
                transform={transform}
              />
            ) : null}
          </Panel>
          <Panel
            testId="fusion-panel-fused"
            label={t('doctor.fusion.panels.fused')}
            {...shared}
            state={
              view === 'pending' ? 'pending' : view === 'failed' ? 'failed' : imageState(fused)
            }
          >
            {view === 'ready' && fused.data ? (
              <Img src={fused.data} alt={t('doctor.fusion.imageAlt.fused')} transform={transform} />
            ) : null}
          </Panel>
        </div>

        {view === 'failed' ? (
          <div
            className="flex flex-wrap items-center gap-3 rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2"
            data-testid="fusion-failed"
          >
            <p className="min-w-0 flex-1 text-table text-error-text">
              <span className="font-semibold">{t('doctor.fusion.failed')}.</span>{' '}
              {t('doctor.fusion.failedDetail')}
            </p>
            <Button variant="outline" size="sm" onClick={retry} disabled={run.isPending}>
              <RotateCcwIcon strokeWidth={1.75} />
              {run.isPending ? t('doctor.fusion.retrying') : t('doctor.fusion.retry')}
            </Button>
          </div>
        ) : null}

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2 flex flex-col gap-2 pt-6">
            <label htmlFor={`blend-${visit._id}`} className="text-xs font-semibold">
              {t('doctor.fusion.blend.label')}
            </label>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">{t('doctor.fusion.blend.mri')}</span>
              <input
                id={`blend-${visit._id}`}
                type="range"
                min={0}
                max={100}
                step={1}
                value={blend}
                onChange={(e) => setBlend(clampBlend(Number(e.target.value)))}
                aria-valuetext={blendLabel}
                data-testid="fusion-blend"
                className="h-9 min-w-0 flex-1 cursor-pointer accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-md"
              />
              <span className="text-xs text-muted-foreground">{t('doctor.fusion.blend.pet')}</span>
            </div>
            <p className="font-mono text-table tabular-nums" data-testid="fusion-blend-value">
              {blendLabel}
            </p>
            <p className="text-xs text-muted-foreground">{t('doctor.fusion.blend.help')}</p>
          </div>
          <Panel
            testId="fusion-panel-blend"
            label={t('doctor.fusion.panels.blend')}
            {...shared}
            state={paths.mri && paths.pet ? imageState(mri, pet) : 'missing'}
          >
            {mri.data && pet.data ? (
              <>
                <Img
                  src={mri.data}
                  alt={t('doctor.fusion.imageAlt.blend', { label: blendLabel })}
                  transform={transform}
                />
                <Img
                  src={pet.data}
                  alt=""
                  transform={transform}
                  style={{ opacity: petOpacity(blend) }}
                  testId="fusion-blend-pet"
                />
              </>
            ) : null}
          </Panel>
        </div>

        {view === 'ready' && visit.fusion ? <TechnicalDetails fusion={visit.fusion} /> : null}
      </div>
    </Region>
  );
}

type PanelState = 'loading' | 'ready' | 'error' | 'pending' | 'failed' | 'missing';

function imageState(...qs: { data?: string | undefined; isError: boolean }[]): PanelState {
  if (qs.some((q) => q.isError)) return 'error';
  return qs.every((q) => q.data) ? 'ready' : 'loading';
}

function Img({
  src,
  alt,
  transform,
  style,
  testId,
}: {
  src: string;
  alt: string;
  transform: string;
  style?: React.CSSProperties;
  testId?: string;
}) {
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      data-testid={testId}
      // Every panel (MRI, PET, Fused, both Blend layers) uses this one fit: the whole image,
      // centred, in the same square well. The fusion service pads to a centred square the
      // same way (§10.3), so zoom, pan and the blend overlay line up for any aspect ratio.
      className="absolute inset-0 size-full object-contain object-center select-none"
      style={{ transform, ...style }}
    />
  );
}

/** One image well: label above, a square black well; drag pans every panel when zoomed. */
function Panel({
  testId,
  label,
  state,
  zoom,
  pan,
  onPan,
  children,
}: {
  testId: string;
  label: string;
  state: PanelState;
  zoom: number;
  pan: Pan;
  onPan: (p: Pan) => void;
  children?: React.ReactNode;
}) {
  const t = useStaffT();
  const drag = React.useRef<{ x: number; y: number; pan: Pan; size: number } | null>(null);
  const canPan = zoom > ZOOM_MIN && state === 'ready';

  const message =
    state === 'pending'
      ? t('doctor.fusion.pending')
      : state === 'failed'
        ? t('doctor.fusion.failed')
        : state === 'error'
          ? t('doctor.fusion.imageFailed')
          : state === 'missing'
            ? t('doctor.fusion.noSource')
            : null;

  return (
    <figure className="flex min-w-0 flex-col gap-1" data-testid={testId} data-state={state}>
      <figcaption className="text-xs font-semibold">{label}</figcaption>
      <div
        className={cn(
          'relative aspect-square w-full touch-none overflow-hidden rounded-md bg-image-well',
          canPan && 'cursor-grab active:cursor-grabbing',
        )}
        onPointerDown={(e) => {
          if (!canPan) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            pan,
            size: e.currentTarget.getBoundingClientRect().width || 1,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          onPan({
            x: d.pan.x + (e.clientX - d.x) / d.size,
            y: d.pan.y + (e.clientY - d.y) / d.size,
          });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {state === 'ready' ? children : null}
        {state === 'loading' ? (
          <div className="absolute inset-0 bg-image-well" aria-hidden />
        ) : null}
        {message ? (
          <p className="absolute inset-0 flex items-center justify-center p-3 text-center text-table text-image-well-fg">
            {message}
          </p>
        ) : null}
      </div>
    </figure>
  );
}

function TechnicalDetails({ fusion }: { fusion: NonNullable<VisitDetail['visit']['fusion']> }) {
  const t = useStaffT();
  const modelKey = `doctor.fusion.details.modelNames.${fusion.model}`;
  const modelName = t(modelKey) === modelKey ? fusion.model : t(modelKey);
  return (
    // A section of the fusion region (top divider, full width), not a card inside a card
    // (arogya-ui §1).
    <CollapsiblePanel
      className="-mx-4 -mb-3 rounded-none border-x-0 border-b-0"
      title={t('doctor.fusion.details.title')}
      meta={t('doctor.fusion.details.meta', {
        model: modelName,
        time: formatFusionTime(fusion.ms),
      })}
    >
      <div className="px-4 py-3" data-testid="fusion-details">
        <table className="w-full text-table">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-3 font-medium">{t('doctor.fusion.details.metric')}</th>
              <th className="py-1 pr-3 text-right font-medium">
                {t('doctor.fusion.details.value')}
              </th>
              <th className="py-1 pr-3 font-medium">{t('doctor.fusion.details.meaning')}</th>
              <th className="py-1 font-medium">{t('doctor.fusion.details.better')}</th>
            </tr>
          </thead>
          <tbody>
            {METRIC_KEYS.map((k) => (
              <tr
                key={k}
                className="border-t border-border align-top"
                data-testid="fusion-metric"
                data-metric={k}
              >
                <td className="py-1.5 pr-3 font-semibold whitespace-nowrap">
                  {t(`doctor.fusion.metrics.${k}.name`)}
                </td>
                <td className="py-1.5 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                  {formatMetric(k, fusion.metrics[k])}
                </td>
                <td className="py-1.5 pr-3">{t(`doctor.fusion.metrics.${k}.meaning`)}</td>
                <td className="py-1.5 whitespace-nowrap text-muted-foreground">
                  {t(`doctor.fusion.metrics.${k}.better`)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          {t('doctor.fusion.details.model')}: {modelName} · {t('doctor.fusion.details.time')}:{' '}
          {formatFusionTime(fusion.ms)}
        </p>
        {/* The fusion service masks every method (fusion-service/app/masking.py, threshold 10),
            so the metrics above are for the image shown. */}
        <p className="mt-1 text-xs text-muted-foreground" data-testid="fusion-background">
          {t('doctor.fusion.details.background')}
        </p>
      </div>
    </CollapsiblePanel>
  );
}
