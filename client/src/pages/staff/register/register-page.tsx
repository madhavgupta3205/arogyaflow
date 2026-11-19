import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, errorMessage } from '@/api/client';
import {
  useDepartments,
  useEmergencyHandoff,
  usePatientLookup,
  useRegisterVisit,
  useSettings,
  useTriagePreview,
} from '@/api/queries';
import type { RegisterBody, Slip as SlipData, TriageResult } from '@/api/types';
import { ErrorState, LoadingLines, Notice } from '@/components/page-state';
import { Slip } from '@/components/slip';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { useNow } from '@/hooks/use-socket';
import { useStaffT } from '@/i18n/use-staff-t';
import { buildChangeReason, EMPTY_REASON, type ReasonValue } from '@/lib/change-reason';
import { type Band, type DeptCode, type Gender } from '@/lib/domain';
import { isAfterTime } from '@/lib/format';
import {
  EMPTY_FORM,
  findDuplicate,
  isValidPhone,
  normalisePhone,
  parseAge,
  shouldAutoFollowUp,
  toTriageInput,
  triageKey,
  validateRegisterForm,
  type RegisterFormValues,
} from '@/lib/registration';
import { EmergencyHandoffPanel } from './emergency-handoff-panel';
import { RegisterForm } from './register-form';
import { TriageResultPanel } from './triage-result-panel';
import { publicBaseUrl } from '@/lib/public-url';
import { initialBandFor, splitPreview, triageRerunReason } from '@/lib/triage-result';

// §11.2a Register: phone lookup → form (§8.2) → Run triage → result card (§8.9) →
// Confirm → token + slip (§12.3) → form resets for the next patient.

interface Issued {
  slip: SlipData;
  band: Band;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = React.useState(value);
  React.useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

export default function RegisterPage() {
  const t = useStaffT();
  const [params] = useSearchParams();
  const departments = useDepartments();
  const settings = useSettings();
  const now = useNow(30_000);

  const [form, setForm] = React.useState<RegisterFormValues>(() => ({
    ...EMPTY_FORM,
    phone: params.get('phone') ?? '',
    followUp: params.get('followUp') === '1',
  }));
  const [followUpTouched, setFollowUpTouched] = React.useState(params.get('followUp') === '1');
  const [showErrors, setShowErrors] = React.useState(false);

  const [result, setResult] = React.useState<TriageResult | null>(null);
  const [resultKey, setResultKey] = React.useState<string | null>(null);
  // Prompt 9: the preview's signed token, sent back with the result on Confirm.
  const [previewToken, setPreviewToken] = React.useState<string | null>(null);
  // The server refused the result (expired or no longer valid): run triage again.
  const [rerun, setRerun] = React.useState<'EXPIRED' | 'INVALID' | null>(null);
  const [keptReason, setKeptReason] = React.useState<string | null>(null);
  // §8.8: null = nothing preselected (LOW confidence); staff must choose.
  const [finalBand, setFinalBand] = React.useState<Band | null>(null);
  const [bandError, setBandError] = React.useState<string | undefined>();
  const [reason, setReason] = React.useState<ReasonValue>(EMPTY_REASON);
  const [reasonError, setReasonError] = React.useState<string | undefined>();
  const [issued, setIssued] = React.useState<Issued | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const phoneRef = React.useRef<HTMLInputElement>(null);
  const confirmRef = React.useRef<HTMLButtonElement>(null);
  const printRef = React.useRef<HTMLButtonElement>(null);
  const resultRef = React.useRef<HTMLDivElement>(null);

  const preview = useTriagePreview();
  const register = useRegisterVisit();
  const emergency = useEmergencyHandoff();

  // ---- phone lookup (§11.2a) ----
  const phone = normalisePhone(form.phone);
  const debouncedPhone = useDebounced(isValidPhone(phone) ? phone : null, 250);
  const lookup = usePatientLookup(isValidPhone(phone) ? debouncedPhone : null);
  const lookupData = lookup.data && debouncedPhone === phone ? lookup.data : undefined;

  // Autofill once per looked-up patient.
  const filledFor = React.useRef<string | null>(null);
  React.useEffect(() => {
    const p = lookupData?.patient;
    if (!p || filledFor.current === p._id) return;
    filledFor.current = p._id;
    setForm((f) => ({ ...f, name: p.name, age: String(p.age), gender: p.gender as Gender }));
  }, [lookupData]);
  React.useEffect(() => {
    if (!isValidPhone(phone)) filledFor.current = null;
  }, [phone]);

  // Follow-up auto-tick (§8.2) unless staff changed it by hand.
  const followUpAuto = shouldAutoFollowUp(lookupData, form.dept, form.name);
  const followUp = followUpTouched ? form.followUp : followUpAuto;

  const duplicate = findDuplicate(lookupData, form.dept, form.name);
  const errors = validateRegisterForm(form);
  const currentKey = triageKey(form);
  const stale = result !== null && (resultKey !== currentKey || rerun !== null);
  const staleMessage =
    rerun === 'EXPIRED'
      ? t('staff.register.result.expired')
      : rerun === 'INVALID'
        ? t('staff.register.result.invalid')
        : t('staff.register.staleResult');

  const deptName = React.useCallback(
    (d: DeptCode) => departments.data?.find((x) => x.code === d)?.name ?? t(`domain.dept.${d}`),
    [departments.data, t],
  );

  const lateWarning =
    settings.data && isAfterTime(now, settings.data.registrationCloseTime)
      ? t('staff.register.lateWarning', { time: settings.data.registrationCloseTime })
      : null;

  function patch(p: Partial<RegisterFormValues>) {
    setForm((f) => ({ ...f, ...p }));
    setSubmitError(null);
  }

  function resetForNext() {
    setForm(EMPTY_FORM);
    setFollowUpTouched(false);
    setShowErrors(false);
    setResult(null);
    setResultKey(null);
    setPreviewToken(null);
    setRerun(null);
    setKeptReason(null);
    setFinalBand(null);
    setBandError(undefined);
    setReason(EMPTY_REASON);
    setReasonError(undefined);
    setSubmitError(null);
    filledFor.current = null;
    preview.reset();
  }

  function focusResult(r: TriageResult) {
    window.requestAnimationFrame(() => {
      if (r.redFlags.length > 0) {
        resultRef.current?.querySelector<HTMLButtonElement>('[role="alert"] button')?.focus();
      } else {
        confirmRef.current?.focus();
      }
    });
  }

  function runTriage() {
    setShowErrors(true);
    if (Object.keys(errors).length > 0 || duplicate) {
      window.requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setIssued(null);
    setSubmitError(null);
    const key = currentKey;
    preview.mutate(toTriageInput(form), {
      onSuccess: (p) => {
        const { result: r, previewToken: token } = splitPreview(p);
        setResult(r);
        setResultKey(key);
        setPreviewToken(token);
        setRerun(null);
        setSubmitError(null);
        setKeptReason(null);
        setFinalBand(initialBandFor(r));
        setBandError(undefined);
        setReason(EMPTY_REASON);
        setReasonError(undefined);
        focusResult(r);
      },
    });
  }

  function patientBody(): RegisterBody['patient'] {
    return {
      name: form.name.trim(),
      age: parseAge(form.age) ?? 0,
      gender: form.gender as Gender,
      phone,
    };
  }

  /** A refusal that means "run triage again" marks the result stale; true if handled. */
  function handleRerun(err: unknown): boolean {
    const why = triageRerunReason(err instanceof ApiError ? err.code : undefined);
    if (!why) return false;
    setRerun(why);
    setSubmitError(null);
    return true;
  }

  function confirm() {
    if (!result || stale) return;
    if (finalBand === null) {
      setBandError(t('staff.register.result.chooseBand'));
      window.requestAnimationFrame(() =>
        resultRef.current?.querySelector<HTMLButtonElement>('[role="radio"]')?.focus(),
      );
      return;
    }
    let changeReason: string | undefined;
    if (finalBand !== result.suggestedBand) {
      const r = buildChangeReason(reason, {
        OBSERVED: t('domain.changeReason.OBSERVED'),
        CLARIFIED: t('domain.changeReason.CLARIFIED'),
        CLINICAL: t('domain.changeReason.CLINICAL'),
        OTHER: t('domain.changeReason.OTHER'),
      });
      if (!r) {
        setReasonError(t('common.required'));
        return;
      }
      changeReason = r;
    }
    const body: RegisterBody = {
      patient: patientBody(),
      deptCode: form.dept as DeptCode,
      followUp,
      triageInput: toTriageInput(form),
      triageResult: result,
      finalBand,
      ...(changeReason ? { changeReason } : {}),
      ...(keptReason ? { redFlagOverrideReason: keptReason } : {}),
      ...(previewToken ? { previewToken } : {}),
    };
    register.mutate(body, {
      onSuccess: (r) => {
        setIssued({ slip: r.slip, band: finalBand });
        toast({ title: t('staff.register.tokenIssued', { token: r.slip.token }), tone: 'success' });
        resetForNext();
        window.requestAnimationFrame(() => printRef.current?.focus());
      },
      onError: (err) => {
        if (handleRerun(err)) return;
        if (err instanceof ApiError && err.code === 'DUPLICATE_VISIT') {
          setSubmitError(
            t('staff.register.duplicateTitle', { token: String(err.details?.token ?? '—') }),
          );
        } else {
          setSubmitError(`${t('staff.register.registerFailed')} ${errorMessage(err)}`);
        }
      },
    });
  }

  function sendToEmergency() {
    if (!result || stale) return;
    const name = form.name.trim();
    emergency.mutate(
      {
        patient: patientBody(),
        deptCode: form.dept as DeptCode,
        triageInput: toTriageInput(form),
        triageResult: result,
        ...(previewToken ? { previewToken } : {}),
      },
      {
        onSuccess: () => {
          toast({ title: t('staff.register.emergencySent', { name }), tone: 'success' });
          resetForNext();
          setIssued(null);
          window.requestAnimationFrame(() => phoneRef.current?.focus());
        },
        onError: (err) => {
          if (handleRerun(err)) return;
          setSubmitError(`${t('staff.register.emergencyFailed')} ${errorMessage(err)}`);
        },
      },
    );
  }

  const busy = register.isPending || emergency.isPending;

  let right: React.ReactNode;
  if (preview.isPending) {
    right = (
      <div aria-live="polite">
        <p className="text-base text-muted-foreground">{t('staff.register.running')}</p>
        <LoadingLines lines={5} className="px-0" />
      </div>
    );
  } else if (preview.isError) {
    right = (
      <ErrorState
        message={`${t('staff.register.triageFailed')} ${errorMessage(preview.error)}`}
        onRetry={runTriage}
      />
    );
  } else if (result) {
    right = (
      <TriageResultPanel
        result={result}
        stale={stale}
        staleMessage={staleMessage}
        keptReason={keptReason}
        onKeep={(r) => {
          setKeptReason(r);
          setFinalBand('URGENT'); // §8.9: band defaults to URGENT
          setBandError(undefined);
          window.requestAnimationFrame(() => confirmRef.current?.focus());
        }}
        onUndoKeep={() => setKeptReason(null)}
        onEmergency={sendToEmergency}
        finalBand={finalBand}
        onBand={(b) => {
          setFinalBand(b);
          setBandError(undefined);
          setReasonError(undefined);
        }}
        bandError={bandError}
        reason={reason}
        onReason={(v) => {
          setReason(v);
          setReasonError(undefined);
        }}
        reasonError={reasonError}
        onConfirm={confirm}
        busy={busy}
        confirmRef={confirmRef}
      />
    );
  } else if (issued) {
    right = (
      <section aria-labelledby="slip-h" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="slip-h" className="text-title font-semibold">
            {t('staff.register.slipHeading', { token: issued.slip.token })}
          </h2>
          <div className="ml-auto flex gap-2">
            <Button
              ref={printRef}
              onClick={() => {
                window.print();
                phoneRef.current?.focus();
              }}
            >
              {t('staff.register.print')}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setIssued(null);
                phoneRef.current?.focus();
              }}
            >
              {t('staff.register.nextPatient')}
            </Button>
          </div>
        </div>
        <div className="self-start rounded-lg border border-border">
          <Slip slip={issued.slip} band={issued.band} origin={publicBaseUrl()} />
        </div>
      </section>
    );
  } else {
    right = <p className="text-base text-muted-foreground">{t('staff.register.result.empty')}</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
        <div className="min-w-0">
          <RegisterForm
            values={{ ...form, followUp }}
            onChange={patch}
            onFollowUpTouched={() => setFollowUpTouched(true)}
            errors={errors}
            showErrors={showErrors}
            onRunTriage={runTriage}
            onClear={() => {
              resetForNext();
              setIssued(null);
              phoneRef.current?.focus();
            }}
            running={preview.isPending}
            lookup={{
              phoneValid: isValidPhone(phone),
              loading: isValidPhone(phone) && (lookup.isFetching || debouncedPhone !== phone),
              error: lookup.isError,
              data: lookupData,
            }}
            duplicate={duplicate}
            followUpAuto={followUpAuto}
            followUpLookbackDays={settings.data?.followUpLookbackDays ?? 60}
            lateWarning={lateWarning}
            phoneRef={phoneRef}
            deptName={deptName}
          />
        </div>
        <div ref={resultRef} className="min-w-0 xl:sticky xl:top-[76px] xl:self-start">
          {submitError ? (
            <Notice tone="error" className="mb-4">
              {submitError}
            </Notice>
          ) : null}
          {right}
        </div>
      </div>
      <EmergencyHandoffPanel />
    </div>
  );
}
