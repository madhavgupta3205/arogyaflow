import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from 'recharts';
import type { TooltipContentProps } from 'recharts';
import { useStaffT } from '@/i18n/use-staff-t';
import { axisTicks, formatWait, type WaitChartRow } from '@/lib/stats';

// §20.2 "simple bar chart of average wait per band" (Recharts), per the dataviz skill:
// one series in one validated hue, so no legend (the title names it); bars in the
// natural band order on one baseline, ≤ 24 px thick with a 4 px rounded end; the value
// at each bar's tip in text ink; hairline vertical grid; a hover tooltip per bar. The
// table beside it is the table view.

const ROW = 44;
const BAR = 20;
const WIDTH = 440;

function ChartTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  const t = useStaffT();
  const row = active ? (payload?.[0]?.payload as WaitChartRow | undefined) : undefined;
  if (!row) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-table text-popover-foreground shadow-overlay">
      <p className="font-semibold">{row.label}</p>
      <p className="tabular-nums text-muted-foreground">
        {t('staff.stats.tooltip', {
          called: row.called,
          avg: formatWait(row.called ? row.avg : null),
          max: formatWait(row.max),
        })}
      </p>
    </div>
  );
}

export function WaitChart({ rows }: { rows: WaitChartRow[] }) {
  const t = useStaffT();
  const { max, ticks } = axisTicks(rows);
  const data = rows.map((r) => ({ ...r, avgText: formatWait(r.called ? r.avg : null) }));
  const summary = rows
    .map((r) =>
      t('staff.stats.chartRow', { label: r.label, avg: formatWait(r.called ? r.avg : null) }),
    )
    .join(', ');
  return (
    <figure className="m-0" aria-label={t('staff.stats.chartLabel', { summary })} role="img">
      <BarChart
        layout="vertical"
        width={WIDTH}
        height={rows.length * ROW + 32}
        data={data}
        margin={{ top: 4, right: 56, bottom: 4, left: 8 }}
        barCategoryGap={(ROW - BAR) / 2}
        accessibilityLayer={false}
      >
        <CartesianGrid horizontal={false} stroke="var(--chart-grid)" strokeWidth={1} />
        <XAxis
          type="number"
          domain={[0, max]}
          ticks={ticks}
          allowDecimals={false}
          tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
          axisLine={{ stroke: 'var(--chart-grid)' }}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={72}
          tick={{ fill: 'var(--foreground)', fontSize: 13 }}
          axisLine={{ stroke: 'var(--chart-grid)' }}
          tickLine={false}
        />
        <Tooltip
          content={<ChartTooltip />}
          cursor={{ fill: 'var(--row-hover)' }}
          isAnimationActive={false}
        />
        <Bar
          dataKey="avg"
          fill="var(--chart-series)"
          barSize={BAR}
          radius={[0, 4, 4, 0]}
          isAnimationActive={false}
          minPointSize={0}
        >
          <LabelList
            dataKey="avgText"
            position="right"
            offset={8}
            fill="var(--foreground)"
            fontSize={13}
          />
        </Bar>
      </BarChart>
    </figure>
  );
}
