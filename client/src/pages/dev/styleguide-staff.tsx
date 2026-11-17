// Styleguide section for the Prompt 5b Staff Desk parts. Dev only; sample data only.
import * as React from 'react';
import { BandSelector } from '@/components/band-selector';
import { ChoiceGroup } from '@/components/choice-group';
import { ConfidenceBadge, TagChip } from '@/components/chips';
import { Countdown } from '@/components/countdown';
import { EmptyState, ErrorState, LoadingLines, Notice } from '@/components/page-state';
import { QrCode } from '@/components/qr-code';
import { ReasonPicker } from '@/components/reason-picker';
import { Slip } from '@/components/slip';
import { SymptomChipPicker } from '@/components/symptom-chip-picker';
import { CollapsiblePanel } from '@/components/ui/collapsible-panel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EMPTY_REASON, type ReasonValue } from '@/lib/change-reason';
import { CONFIDENCES, SEVERITIES, type Band, type ChipKey, type Severity } from '@/lib/domain';
import type { Slip as SlipData } from '@/api/types';
import { STAFF_SECTION } from './sample-data';

const SAMPLE_SLIP: SlipData = {
  token: 'M-043',
  deptCode: 'M',
  deptName: 'General Medicine',
  deptNameHi: 'सामान्य चिकित्सा',
  lane: 'NEW',
  issuedAt: '2026-11-18T10:42:00+05:30',
  publicId: 'Ab3dE5gH7j',
  patientPath: '/p/Ab3dE5gH7j',
  estimate: { kind: 'RANGE', estimate: 30, min: 25, max: 40 },
  maxWaitMinutes: 90,
};

export function StaffPartsSection({
  Section,
  Sub,
}: {
  Section: React.ComponentType<{
    id: string;
    title: string;
    note?: string;
    children: React.ReactNode;
  }>;
  Sub: React.ComponentType<{ title: string; children: React.ReactNode }>;
}) {
  const [band, setBand] = React.useState<Band>('PRIORITY');
  const [reason, setReason] = React.useState<ReasonValue>({ choice: 'OTHER', other: '' });
  const [reason2, setReason2] = React.useState<ReasonValue>(EMPTY_REASON);
  const [chips, setChips] = React.useState<ChipKey[]>(['FEVER', 'COUGH']);
  const [sev, setSev] = React.useState<Severity | ''>('Moderate');
  const [now] = React.useState(() => new Date('2026-11-18T10:42:00+05:30'));
  return (
    <Section
      id={STAFF_SECTION.id}
      title={STAFF_SECTION.label}
      note="Built for the Staff Desk (Prompt 5b). Selected states are neutral; teal stays for primary actions."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Sub title="Row tags">
          <div className="flex flex-wrap gap-2">
            {(['FOLLOW_UP', 'REFERRAL', 'REJOINED', 'CAPPED', 'NURSE_CHECK'] as const).map((t) => (
              <TagChip key={t} tag={t} />
            ))}
          </div>
        </Sub>
        <Sub title="Confidence">
          <div className="flex flex-wrap gap-2">
            {CONFIDENCES.map((c) => (
              <ConfidenceBadge key={c} confidence={c} />
            ))}
          </div>
        </Sub>
        <Sub title="Band selector (suggested: Priority)">
          <BandSelector
            label="Final band"
            value={band}
            onChange={setBand}
            suggested="PRIORITY"
            className="max-w-[420px]"
          />
        </Sub>
        <Sub title="Choice group">
          <span id="sg-sev" className="sr-only">
            Severity
          </span>
          <ChoiceGroup
            labelledBy="sg-sev"
            options={SEVERITIES.map((s) => ({ value: s, label: s }))}
            value={sev}
            onChange={setSev}
          />
        </Sub>
        <Sub title="Reason picker (Other + text)">
          <ReasonPicker label="Reason for changing the band" value={reason} onChange={setReason} />
        </Sub>
        <Sub title="Reason picker (error)">
          <ReasonPicker
            label="Reason for changing the band"
            value={reason2}
            onChange={setReason2}
            error="Required"
          />
        </Sub>
      </div>
      <Sub title="Symptom chips (English + Hindi; one Tab stop, arrows move, Space toggles)">
        <span id="sg-chips" className="sr-only">
          Symptoms
        </span>
        <SymptomChipPicker labelledBy="sg-chips" value={chips} onChange={setChips} />
      </Sub>
      <div className="grid gap-6 lg:grid-cols-2">
        <Sub title="Tabs">
          <Tabs defaultValue="M">
            <TabsList aria-label="Departments">
              <TabsTrigger value="M">General Medicine</TabsTrigger>
              <TabsTrigger value="O">Orthopaedics</TabsTrigger>
              <TabsTrigger value="N">Neurology</TabsTrigger>
            </TabsList>
            <TabsContent value="M" className="pt-3 text-base">
              Medicine queue
            </TabsContent>
            <TabsContent value="O" className="pt-3 text-base">
              Orthopaedics queue
            </TabsContent>
            <TabsContent value="N" className="pt-3 text-base">
              Neurology queue
            </TabsContent>
          </Tabs>
        </Sub>
        <Sub title="Countdown (normal, last 5 min, over)">
          <div className="flex gap-6 text-base">
            <Countdown deadline={new Date(now.getTime() + 17 * 60_000 + 4000)} now={now} />
            <Countdown deadline={new Date(now.getTime() + 4 * 60_000 + 30_000)} now={now} />
            <Countdown deadline={new Date(now.getTime() - 1000)} now={now} />
          </div>
        </Sub>
        <Sub title="Collapsible panel">
          <CollapsiblePanel title="Emergency handoff" meta="2 today" defaultOpen>
            <EmptyState title="No patients sent to Emergency today" />
          </CollapsiblePanel>
        </Sub>
        <Sub title="Notices">
          <div className="flex flex-col gap-2">
            <Notice tone="warning">Registration closes at 13:00.</Notice>
            <Notice tone="error" title="Already in queue: token M-031">
              This patient has an open visit in General Medicine today.
            </Notice>
            <Notice tone="info">AI fallback used: the rules alone decided this result.</Notice>
          </div>
        </Sub>
        <Sub title="Block states (loading, error)">
          <div className="rounded-lg border border-border">
            <LoadingLines />
            <ErrorState message="Couldn't load this visit." onRetry={() => {}} />
          </div>
        </Sub>
        <Sub title="QR code">
          <QrCode value="http://localhost:5173/p/Ab3dE5gH7j" label="Patient link" />
        </Sub>
      </div>
      <Sub title="Slip, 80 mm (§12.3). Black on white; prints alone.">
        <div className="w-fit rounded-lg border border-border">
          <Slip slip={SAMPLE_SLIP} band="ROUTINE" origin="http://localhost:5173" />
        </div>
      </Sub>
    </Section>
  );
}
