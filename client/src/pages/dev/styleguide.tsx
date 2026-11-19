import * as React from 'react';
import {
  BellRingIcon,
  ColumnsIcon,
  FlagIcon,
  FormInputIcon,
  LayersIcon,
  LogOutIcon,
  MousePointerClickIcon,
  PaletteIcon,
  PhoneIcon,
  StethoscopeIcon,
  FlaskConicalIcon,
  TableIcon,
  TagIcon,
  TvIcon,
  TypeIcon,
  UserPlusIcon,
} from 'lucide-react';
import { AppNavItem, AppShell, SplitPane } from '@/components/layout/app-shell';
import { AiTag, BandChip, LaneChip, StatusChip } from '@/components/chips';
import { RedFlagBanner } from '@/components/red-flag-banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  dialogPanelClass,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableEmptyRow,
  TableErrorRow,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeletonRows,
} from '@/components/ui/table';
import { toast, toastSurfaceClass, Toaster } from '@/components/ui/toast';
import { BANDS, DOCTOR_STATUSES, LANES, TEST_ORDER_STATUSES, VISIT_STATUSES } from '@/lib/domain';
import { formatClock, formatMinutes, formatRange } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  DIAGNOSTICS_SECTION,
  DOCTOR_SECTION,
  HINDI_SAMPLES,
  SAMPLE_ROWS,
  STAFF_SECTION,
} from './sample-data';
import { StaffPartsSection } from './styleguide-staff';
import { DoctorPartsSection } from './styleguide-doctor';
import { DiagnosticsPartsSection } from './styleguide-diagnostics';

const SECTIONS = [
  { id: 'colours', label: 'Colours', icon: PaletteIcon },
  { id: 'type', label: 'Typography', icon: TypeIcon },
  { id: 'buttons', label: 'Buttons', icon: MousePointerClickIcon },
  { id: 'forms', label: 'Forms', icon: FormInputIcon },
  { id: 'chips', label: 'Chips and tags', icon: TagIcon },
  { id: 'red-flag', label: 'Red-flag banner', icon: FlagIcon },
  { id: 'tables', label: 'Tables', icon: TableIcon },
  { id: 'overlays', label: 'Dialog and toast', icon: LayersIcon },
  { id: 'split', label: 'Split pane', icon: ColumnsIcon },
  { ...STAFF_SECTION, icon: UserPlusIcon },
  { ...DOCTOR_SECTION, icon: StethoscopeIcon },
  { ...DIAGNOSTICS_SECTION, icon: FlaskConicalIcon },
] as const;

export default function Styleguide() {
  return (
    <AppShell
      title="Styleguide"
      nav={
        <>
          {SECTIONS.map((s) => (
            <AppNavItem key={s.id} icon={s.icon} label={s.label} href={`#${s.id}`} />
          ))}
          <li className="mx-4 my-2 border-t border-border" aria-hidden="true" />
          <AppNavItem icon={PhoneIcon} label="Patient page shell" to="/dev/styleguide/public" />
          <AppNavItem icon={TvIcon} label="TV board shell" to="/dev/styleguide/tv" />
        </>
      }
      navFooter="Dev only. Not built for production."
      topBarEnd={
        <>
          <span className="hidden text-base sm:inline">
            Asha Verma <span className="text-muted-foreground">· Staff</span>
          </span>
          <Button variant="ghost" size="sm">
            <LogOutIcon strokeWidth={1.75} />
            Sign out
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-10">
        <ColoursSection />
        <TypeSection />
        <ButtonsSection />
        <FormsSection />
        <ChipsSection />
        <RedFlagSection />
        <TablesSection />
        <OverlaysSection />
        <StaffPartsSection Section={Section} Sub={Sub} />
        <DoctorPartsSection Section={Section} Sub={Sub} />
        <DiagnosticsPartsSection Section={Section} Sub={Sub} />
      </div>
      <div className="mt-10 -mx-6 border-t border-border">
        <SplitSection />
      </div>
      <Toaster />
    </AppShell>
  );
}

function Section({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-[76px]">
      <h2 id={`${id}-h`} className="text-title font-semibold">
        {title}
      </h2>
      {note ? <p className="mt-1 text-base text-muted-foreground">{note}</p> : null}
      <div className="mt-4 flex flex-col gap-6">{children}</div>
    </section>
  );
}

function Sub({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ colours */

const SWATCHES: {
  group: string;
  items: { name: string; bg: string; fg?: string; border?: boolean }[];
}[] = [
  {
    group: 'Brand and neutrals',
    items: [
      { name: 'primary', bg: 'bg-primary', fg: 'text-primary-foreground' },
      { name: 'foreground', bg: 'bg-foreground', fg: 'text-background' },
      { name: 'muted-foreground', bg: 'bg-muted-foreground', fg: 'text-background' },
      { name: 'muted', bg: 'bg-muted', fg: 'text-foreground' },
      { name: 'border', bg: 'bg-border', fg: 'text-foreground' },
      { name: 'surface', bg: 'bg-surface', fg: 'text-foreground', border: true },
    ],
  },
  {
    group: 'Bands and lanes',
    items: [
      { name: 'band-urgent', bg: 'bg-band-urgent-bg', fg: 'text-band-urgent-fg' },
      { name: 'band-priority', bg: 'bg-band-priority-bg', fg: 'text-band-priority-fg' },
      { name: 'band-routine', bg: 'bg-band-routine-bg', fg: 'text-band-routine-fg' },
      { name: 'lane-review', bg: 'bg-lane-review-bg', fg: 'text-lane-review-fg' },
      { name: 'lane-new', bg: 'bg-lane-new-bg', fg: 'text-lane-new-fg', border: true },
    ],
  },
  {
    group: 'Feedback',
    items: [
      { name: 'success', bg: 'bg-success-bg', fg: 'text-success-fg' },
      { name: 'warning', bg: 'bg-warning-bg', fg: 'text-warning-fg' },
      { name: 'redflag', bg: 'bg-redflag-bg', fg: 'text-redflag-fg' },
      { name: 'error-text', bg: 'bg-surface', fg: 'text-error-text', border: true },
      { name: 'tv-bg', bg: 'bg-tv-bg', fg: 'text-tv-fg' },
    ],
  },
];

function ColoursSection() {
  return (
    <Section
      id="colours"
      title="Colours"
      note="Tokens from client/src/index.css. Components use these names only, never hex."
    >
      {SWATCHES.map((g) => (
        <Sub key={g.group} title={g.group}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {g.items.map((s) => (
              <li key={s.name}>
                <div
                  className={cn(
                    'flex h-12 items-center rounded-md px-3 text-base font-semibold',
                    s.bg,
                    s.fg,
                    s.border && 'border border-border',
                  )}
                >
                  Aa 42
                </div>
                <p className="mt-1 font-mono text-xs text-muted-foreground">{s.name}</p>
              </li>
            ))}
          </ul>
        </Sub>
      ))}
    </Section>
  );
}

/* --------------------------------------------------------------- typography */

function TypeSection() {
  return (
    <Section
      id="type"
      title="Typography"
      note="IBM Plex Sans, Plex Sans Devanagari and Plex Mono. Weights 400 and 600 (500 for table headers)."
    >
      <dl className="grid grid-cols-[140px_1fr] items-baseline gap-x-6 gap-y-3 border-y border-border py-4">
        <dt className="text-xs text-muted-foreground">Page title · 18 / 600</dt>
        <dd className="text-title font-semibold">Medicine queue</dd>
        <dt className="text-xs text-muted-foreground">Base · 14 / 400</dt>
        <dd className="text-base">Call the next patient when the room is free.</dd>
        <dt className="text-xs text-muted-foreground">Table · 13 / 400</dt>
        <dd className="text-table">
          Waited 42 min · arrived {formatClock('2026-11-17T09:58:00+05:30')}
        </dd>
        <dt className="text-xs text-muted-foreground">Table header · 12 / 500</dt>
        <dd className="text-xs font-medium text-muted-foreground">Waited</dd>
        <dt className="text-xs text-muted-foreground">Helper · 12 / 400</dt>
        <dd className="text-xs text-muted-foreground">Use the number on the patient's slip.</dd>
        <dt className="text-xs text-muted-foreground">Chip · 11 / 600</dt>
        <dd>
          <BandChip band="URGENT" />
        </dd>
        <dt className="text-xs text-muted-foreground">Token · mono tabular</dt>
        <dd className="font-mono text-base font-semibold tabular-nums">
          M-003 · M-111 · O-018 · 10:42 · 25–40 min
        </dd>
        <dt className="text-xs text-muted-foreground">Largest desktop · 24</dt>
        <dd className="text-xl font-semibold">M-012</dd>
        <dt className="text-xs text-muted-foreground">Hindi</dt>
        <dd className="flex flex-wrap gap-x-4 gap-y-1 text-base" lang="hi">
          {HINDI_SAMPLES.depts.map((d) => (
            <span key={d.code}>{d.hi}</span>
          ))}
          <span>{HINDI_SAMPLES.room101}</span>
          {HINDI_SAMPLES.chips.map((c) => (
            <span key={c.en}>{c.hi}</span>
          ))}
        </dd>
        <dt className="text-xs text-muted-foreground">Mixed</dt>
        <dd className="text-base">
          Breathlessness / <span lang="hi">साँस फूलना</span> · Chest pain /{' '}
          <span lang="hi">सीने में दर्द</span>
        </dd>
      </dl>
    </Section>
  );
}

/* ------------------------------------------------------------------ buttons */

const VARIANTS = ['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'] as const;
const VARIANT_LABELS: Record<(typeof VARIANTS)[number], string> = {
  default: 'Call next',
  secondary: 'Order tests',
  outline: 'Check in',
  ghost: 'Not here',
  destructive: 'Cancel test',
  link: 'View history',
};

function ButtonsSection() {
  return (
    <Section
      id="buttons"
      title="Buttons"
      note="36 px on desktop, 48 px (touch) on mobile. One teal button per panel."
    >
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-table">
          <thead>
            <tr className="border-b border-border">
              <th
                scope="col"
                className="px-3 py-2 text-left text-xs font-medium text-muted-foreground"
              >
                Variant
              </th>
              {['Rest', 'Focus', 'Disabled', 'Small', 'With icon'].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="px-3 py-2 text-left text-xs font-medium text-muted-foreground"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {VARIANTS.map((v) => (
              <tr key={v} className="border-b border-border last:border-0">
                <td className="px-3 py-3 font-mono text-xs">{v}</td>
                <td className="px-3 py-3">
                  <Button variant={v}>{VARIANT_LABELS[v]}</Button>
                </td>
                <td className="px-3 py-3">
                  <Button variant={v} className="ring-2 ring-ring ring-offset-2">
                    {VARIANT_LABELS[v]}
                  </Button>
                </td>
                <td className="px-3 py-3">
                  <Button variant={v} disabled>
                    {VARIANT_LABELS[v]}
                  </Button>
                </td>
                <td className="px-3 py-3">
                  <Button variant={v} size="sm">
                    {VARIANT_LABELS[v]}
                  </Button>
                </td>
                <td className="px-3 py-3">
                  <Button variant={v}>
                    <BellRingIcon strokeWidth={1.75} />
                    {VARIANT_LABELS[v]}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Sub title="Touch size (patient page)">
        <div className="flex flex-wrap gap-3">
          <Button size="touch">Show my slip</Button>
          <Button size="touch" variant="outline">
            Call the desk
          </Button>
        </div>
      </Sub>
    </Section>
  );
}

/* -------------------------------------------------------------------- forms */

function FormsSection() {
  const [submitted, setSubmitted] = React.useState<string | null>(null);
  return (
    <Section
      id="forms"
      title="Forms"
      note="Label above, 12 px helper or error below, teal focus ring. Enter submits."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            setSubmitted(String(data.get('phone') ?? ''));
          }}
        >
          <Field label="Phone number" helper="10 digits. Used to find returning patients.">
            <Input name="phone" inputMode="numeric" defaultValue="98140 22731" />
          </Field>
          <Field label="Patient name" error="Enter the patient's name.">
            <Input name="name" defaultValue="" />
          </Field>
          <Field label="Full name (long value)">
            <Input defaultValue="Venkatasubramanian Raghunathan Iyengar Ramaswamy" />
          </Field>
          <Field label="Room" helper="Rooms are set on the roster.">
            <Input disabled defaultValue="Room 101" />
          </Field>
          <div className="flex items-center gap-3">
            <Button type="submit">Search patient</Button>
            {submitted !== null ? (
              <span className="text-xs text-muted-foreground">
                Submitted with Enter or click: {submitted}
              </span>
            ) : null}
          </div>
        </form>

        <div className="flex flex-col gap-4">
          <Field label="Department">
            <Select defaultValue="M">
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HINDI_SAMPLES.depts.map((d) => (
                  <SelectItem key={d.code} value={d.code}>
                    {d.en}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Duration" hint="(optional)" helper="How long the main symptom has lasted.">
            <Select>
              <SelectTrigger>
                <SelectValue placeholder="Choose duration" />
              </SelectTrigger>
              <SelectContent>
                {['<1 day', '1–3 days', '4–7 days', '>1 week'].map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Band" error="Choose a band.">
            <Select>
              <SelectTrigger>
                <SelectValue placeholder="Choose band" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="URGENT">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Symptoms in their words">
            <Textarea defaultValue="Teen din se bukhar, saans phool rahi hai" />
          </Field>
          <fieldset className="flex flex-col gap-2.5">
            <legend className="mb-1.5 text-base font-semibold">Checkboxes</legend>
            <CheckRow id="cb-off" label="Follow-up visit" />
            <CheckRow id="cb-on" label="Pregnant" checked />
            <CheckRow id="cb-ind" label="All tests (some selected)" checked="indeterminate" />
            <CheckRow id="cb-dis" label="Interpreter needed (not available today)" disabled />
            <CheckRow id="cb-hi" label="Breathlessness" hindi="साँस फूलना" checked />
          </fieldset>
        </div>
      </div>
    </Section>
  );
}

function CheckRow({
  id,
  label,
  hindi,
  checked,
  disabled,
}: {
  id: string;
  label: string;
  hindi?: string;
  checked?: boolean | 'indeterminate';
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} defaultChecked={checked} disabled={disabled} />
      <Label htmlFor={id} className="font-normal">
        {label}
        {hindi ? (
          <span lang="hi" className="text-muted-foreground">
            {hindi}
          </span>
        ) : null}
      </Label>
    </div>
  );
}

/* -------------------------------------------------------------------- chips */

function ChipsSection() {
  return (
    <Section
      id="chips"
      title="Chips and tags"
      note="Colour is never the only signal: every chip has a label."
    >
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <Sub title="Band">
          <div className="flex flex-wrap gap-2">
            {BANDS.map((b) => (
              <BandChip key={b} band={b} />
            ))}
          </div>
        </Sub>
        <Sub title="Lane">
          <div className="flex flex-wrap gap-2">
            {LANES.map((l) => (
              <LaneChip key={l} lane={l} />
            ))}
          </div>
        </Sub>
        <Sub title="AI output">
          <div className="flex flex-wrap gap-2">
            <AiTag variant="suggestion" />
            <AiTag variant="verify" />
          </div>
        </Sub>
        <Sub title="Feedback">
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex h-5 items-center rounded-md bg-success-bg px-1.5 text-xs font-semibold text-success-fg">
              Saved
            </span>
            <span className="inline-flex h-5 items-center rounded-md bg-warning-bg px-1.5 text-xs font-semibold text-warning-fg">
              Nurse check
            </span>
          </div>
        </Sub>
      </div>
      <div className="grid gap-6 sm:grid-cols-3">
        <Sub title="Visit status">
          <div className="flex flex-wrap gap-2">
            {VISIT_STATUSES.map((s) => (
              <StatusChip key={s} kind="visit" status={s} />
            ))}
          </div>
        </Sub>
        <Sub title="Test order status">
          <div className="flex flex-wrap gap-2">
            {TEST_ORDER_STATUSES.map((s) => (
              <StatusChip key={s} kind="test" status={s} />
            ))}
          </div>
        </Sub>
        <Sub title="Doctor status">
          <div className="flex flex-wrap gap-2">
            {DOCTOR_STATUSES.map((s) => (
              <StatusChip key={s} kind="doctor" status={s} />
            ))}
          </div>
        </Sub>
      </div>
      <Sub title="In context">
        <div className="flex flex-wrap items-center gap-2 text-base">
          <span className="font-mono font-semibold tabular-nums">M-012</span>
          <span lang="hi">सावित्री देवी</span>
          <BandChip band="URGENT" />
          <AiTag />
          <LaneChip lane="NEW" />
          <StatusChip kind="visit" status="WAITING" />
          <span className="text-muted-foreground">Waited {formatMinutes(42)}</span>
        </div>
      </Sub>
    </Section>
  );
}

/* ----------------------------------------------------------------- red flag */

function RedFlagSection() {
  return (
    <Section
      id="red-flag"
      title="Red-flag banner"
      note="The only loud element. Keeping a patient in OPD needs a reason."
    >
      <Sub title="One reason">
        <RedFlagBanner
          reasons={['Chest pain with sweating']}
          onEmergency={() => toast({ title: 'Sent to Emergency (E-1)', tone: 'success' })}
          onKeepInOpd={(r) => toast({ title: 'Kept in OPD', description: r })}
        />
      </Sub>
      <Sub title="Three reasons, one long">
        <RedFlagBanner
          reasons={[
            'Breathlessness at rest',
            'Weakness on one side',
            'Seizure reported: patient says ghar par ek baar daura jaisa pada tha, ab hosh mein hain, and the family says it lasted several minutes',
          ]}
        />
      </Sub>
      <Sub title="Reason field open">
        <RedFlagBanner reasons={['Fainting today']} defaultReasonOpen />
      </Sub>
    </Section>
  );
}

/* ------------------------------------------------------------------- tables */

const COLUMNS = 8;

function QueueHead() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead className="w-20">Token</TableHead>
        <TableHead>Name</TableHead>
        <TableHead numeric>Age</TableHead>
        <TableHead>Band</TableHead>
        <TableHead>Lane</TableHead>
        <TableHead>Status</TableHead>
        <TableHead numeric>Arrived</TableHead>
        <TableHead numeric>Waited</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function TablePanel({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="max-h-[360px] overflow-hidden rounded-lg border border-border">
      <Table aria-label={label}>{children}</Table>
    </div>
  );
}

function TablesSection() {
  return (
    <Section
      id="tables"
      title="Tables"
      note="40 px rows, 13 px text, sticky header, numbers right-aligned. Each state shown below."
    >
      <Sub title="Loaded">
        <TablePanel label="Medicine queue">
          <QueueHead />
          <TableBody>
            {SAMPLE_ROWS.map((r) => (
              <TableRow key={r.token}>
                <TableCell className="font-mono font-semibold whitespace-nowrap tabular-nums">
                  {r.token}
                </TableCell>
                <TableCell className="max-w-[260px]">
                  <span className="block truncate" lang={r.nameLang} title={r.name}>
                    {r.name}
                  </span>
                </TableCell>
                <TableCell numeric>
                  {r.age} {r.sex}
                </TableCell>
                <TableCell>
                  <BandChip band={r.band} />
                </TableCell>
                <TableCell>
                  <LaneChip lane={r.lane} />
                </TableCell>
                <TableCell>
                  <StatusChip kind="visit" status={r.status} />
                </TableCell>
                <TableCell numeric>{formatClock(r.arrivedAt)}</TableCell>
                <TableCell numeric>{formatMinutes(r.waitedMin)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </TablePanel>
      </Sub>
      <div className="grid gap-6 lg:grid-cols-3">
        <Sub title="Loading">
          <TablePanel label="Loading example">
            <QueueHeadCompact />
            <TableBody>
              <TableSkeletonRows rows={4} columns={3} />
            </TableBody>
          </TablePanel>
        </Sub>
        <Sub title="Empty">
          <TablePanel label="Empty example">
            <QueueHeadCompact />
            <TableBody>
              <TableEmptyRow
                columns={3}
                title="No patients waiting in Medicine"
                detail="New registrations appear here."
              />
            </TableBody>
          </TablePanel>
        </Sub>
        <Sub title="Error">
          <TablePanel label="Error example">
            <QueueHeadCompact />
            <TableBody>
              <TableErrorRow
                columns={3}
                message="Couldn't load the queue. Retrying…"
                onRetry={() => toast({ title: 'Retrying now' })}
              />
            </TableBody>
          </TablePanel>
        </Sub>
      </div>
      <p className="text-xs text-muted-foreground">
        Estimated wait format: {formatRange(25, 40)}. Full table has {COLUMNS} columns.
      </p>
    </Section>
  );
}

function QueueHeadCompact() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead className="w-20">Token</TableHead>
        <TableHead>Name</TableHead>
        <TableHead numeric>Waited</TableHead>
      </TableRow>
    </TableHeader>
  );
}

/* ----------------------------------------------------------------- overlays */

function OverlaysSection() {
  return (
    <Section
      id="overlays"
      title="Dialog and toast"
      note="Shadows only on overlays. Static previews first, live triggers below."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Sub title="Dialog (static preview)">
          <div className="rounded-lg bg-muted p-6">
            <div className={dialogPanelClass} role="presentation">
              <div className="flex flex-col gap-1">
                <p className="text-title font-semibold">Mark M-015 as not here?</p>
                <p className="text-base text-muted-foreground">
                  Mohammed Abdul Rahman Siddiqui moves to the missed list. They can rejoin once
                  today.
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline">Keep waiting</Button>
                <Button>Mark not here</Button>
              </div>
            </div>
          </div>
        </Sub>
        <Sub title="Toast (static preview)">
          <div className="flex max-w-[400px] flex-col gap-2">
            <div className={toastSurfaceClass('neutral')}>
              <p className="text-base font-semibold">M-021 checked in for review</p>
              <p className="text-table text-muted-foreground">
                Placed in the Review lane for Dr. Kaur.
              </p>
            </div>
            <div className={toastSurfaceClass('success')}>
              <p className="text-base font-semibold">Tests ordered</p>
              <p className="text-table text-muted-foreground">CBC and chest X-ray for M-007.</p>
            </div>
            <div className={toastSurfaceClass('error')}>
              <p className="text-base font-semibold">Couldn't call the next patient</p>
              <p className="text-table text-muted-foreground">
                Another doctor called M-003 first. The queue has been refreshed.
              </p>
            </div>
          </div>
        </Sub>
      </div>
      <Sub title="Live">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Mark M-015 as not here?</DialogTitle>
                <DialogDescription>
                  Mohammed Abdul Rahman Siddiqui moves to the missed list. They can rejoin once
                  today.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Keep waiting</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button>Mark not here</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Button variant="outline" onClick={() => toast({ title: 'M-021 checked in for review' })}>
            Show toast
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast({ title: 'Tests ordered', description: 'CBC for M-007.', tone: 'success' })
            }
          >
            Show success toast
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast({
                title: "Couldn't call the next patient",
                description: 'Another doctor called M-003 first.',
                tone: 'error',
              })
            }
          >
            Show error toast
          </Button>
        </div>
      </Sub>
    </Section>
  );
}

/* --------------------------------------------------------------- split pane */

function SplitSection() {
  return (
    <section id="split" aria-labelledby="split-h" className="scroll-mt-[52px]">
      <div className="px-6 pt-6 pb-4">
        <h2 id="split-h" className="text-title font-semibold">
          Split pane
        </h2>
        <p className="mt-1 text-base text-muted-foreground">
          Doctor View layout: queue list (38%) and active patient (62%). Each side scrolls on its
          own.
        </p>
      </div>
      <div className="border-t border-border">
        <SplitPane
          leftLabel="Queue"
          rightLabel="Active patient"
          className="lg:h-[520px]"
          left={
            <div>
              <div className="flex h-12 items-center justify-between border-b border-border px-4">
                <span className="text-base font-semibold">Queue · 6 waiting</span>
                <Button size="sm">Call next</Button>
              </div>
              <ul>
                {SAMPLE_ROWS.map((r) => (
                  <li
                    key={r.token}
                    className="flex h-10 items-center gap-3 border-b border-border px-4 text-table hover:bg-row-hover"
                  >
                    <span className="w-12 shrink-0 font-mono font-semibold tabular-nums">
                      {r.token}
                    </span>
                    <span className="min-w-0 flex-1 truncate" lang={r.nameLang}>
                      {r.name}
                    </span>
                    <BandChip band={r.band} />
                    <span className="w-14 shrink-0 text-right tabular-nums text-muted-foreground">
                      {formatMinutes(r.waitedMin)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          }
          right={
            <div className="p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xl font-semibold tabular-nums">M-003</span>
                <BandChip band="URGENT" />
                <LaneChip lane="NEW" />
                <StatusChip kind="visit" status="IN_CONSULT" />
              </div>
              <p className="mt-1 text-base">Venkatasubramanian Raghunathan · 67 M</p>
              <div className="mt-6 border-t border-border pt-4">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold">Triage</h3>
                  <AiTag variant="verify" />
                </div>
                <p className="mt-1 text-base text-muted-foreground">
                  Chest pain with sweating, started this morning. Age 65 or over.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button>Order tests</Button>
                <Button variant="outline">Refer</Button>
                <Button variant="ghost">Complete visit</Button>
              </div>
            </div>
          }
        />
      </div>
    </section>
  );
}
