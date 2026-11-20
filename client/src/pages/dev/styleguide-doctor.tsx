import * as React from 'react';
import { MoreHorizontalIcon } from 'lucide-react';
import { AiTag, BandChip, StatusChip, TagChip, YoursChip } from '@/components/chips';
import { ElapsedTimer } from '@/components/elapsed-timer';
import { ReservedSlot } from '@/components/reserved-slot';
import { ResultFiles } from '@/components/result-files';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import en from '@/i18n/en.json';
import { DOCTOR_SECTION } from './sample-data';

// Prompt 6: the design-system parts added for the Doctor View (§11.3).

export function DoctorPartsSection({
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
  const [calledAt] = React.useState(() => new Date(Date.now() - 135_000));
  return (
    <Section
      id={DOCTOR_SECTION.id}
      title={DOCTOR_SECTION.label}
      note="Built for the Doctor View (Prompt 6). Files are fetched with the session token; the token never goes in a URL."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Sub title="Timer since call (mm:ss, Plex Mono)">
          <div className="flex items-baseline gap-4">
            <ElapsedTimer since={calledAt} className="text-xl" label="Since call" />
            <ElapsedTimer since={calledAt} className="text-base" />
          </div>
        </Sub>
        <Sub title="Queue row: Yours chip and row menu">
          <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
            <span className="w-16 font-mono font-semibold">MR-002</span>
            <span className="min-w-0 flex-1 truncate font-semibold">
              Venkatasubramanian Raghunathan
            </span>
            <BandChip band="PRIORITY" />
            <YoursChip />
            <TagChip tag="FOLLOW_UP" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Actions for MR-002">
                  <MoreHorizontalIcon strokeWidth={1.75} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem>{en.doctor.queue.callSpecific}</DropdownMenuItem>
                <DropdownMenuItem disabled>Disabled item</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </Sub>
        <Sub title="Fusion status chips (§10.4; Prompt 10) and the AI tag of the fused image">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip kind="fusion" status="PENDING" />
            <StatusChip kind="fusion" status="READY" />
            <StatusChip kind="fusion" status="FAILED" />
            <StatusChip kind="fusion" status="NOT_APPLICABLE" />
            <AiTag variant="verify" />
          </div>
          <p className="mt-2 text-table font-semibold">{en.doctor.fusion.disclaimer}</p>
        </Sub>
        <Sub title="Reserved slot (later prompt; no fake content)">
          <div className="flex flex-col gap-3">
            <ReservedSlot
              title={en.doctor.slots.summary.title}
              detail={en.doctor.slots.summary.detail}
            />
          </div>
        </Sub>
        <Sub title="Result files: a PDF (open only) and none uploaded">
          <div className="flex flex-col gap-3">
            <ResultFiles
              visitId="sample"
              orderId="sample"
              files={[
                {
                  path: 'sample.pdf',
                  mimeType: 'application/pdf',
                  originalName: 'cbc-report-venkatasubramanian.pdf',
                  size: 120_000,
                },
              ]}
            />
            <ResultFiles visitId="sample" orderId="sample" files={[]} />
          </div>
        </Sub>
      </div>
    </Section>
  );
}
