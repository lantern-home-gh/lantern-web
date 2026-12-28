// budget-charts.tsx: the budget's charts on shadcn's Chart (recharts): planned against actual, income against
// expenses, the running total left over, where the money went, the money's flows, and Home's pace.
"use client";

// Every chart is one axis, thin marks with 4 px rounded data ends and 2 px gaps, a legend whenever it has two or more
// series, and a tooltip on hover; colours are member accents in a fixed order, checked to stay apart under the three
// common colour-vision deficiencies. Each one is an image named by a summary, since the page's table beside it holds
// the same figures for screen readers and the keyboard.

import type { FlowNode, Flows } from "@app/shared";
import { useId, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  Sankey,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

/**
 * The categorical order, fixed, never cycled: sky, tangerine, lavender, mint, sunflower, then slate for Other. Each
 * neighbour stays at least 10 apart (OKLab ×100) under protanopia, deuteranopia, and tritanopia.
 */
const SLICE_COLOURS = ["sky", "tangerine", "lavender", "mint", "sunflower"] as const;
const OTHER_COLOUR = "slate";

/** A member accent as a CSS variable, so it follows the theme and the design tokens. */
const accent = (name: string) => `var(--member-${name}-accent)`;

/** How a chart writes money: minor units in, the locale's currency out. */
export type MoneyText = (minor: number) => string;

/** One named slice of spending, in minor units. */
export interface Slice {
  readonly name: string;
  readonly value: number;
}

/**
 * The donut's slices: the largest few as they are and the rest folded into one, so no slice needs a hue past the fixed
 * order.
 *
 * @param slices - Spending by category, any order; those at zero or below are left out.
 * @param otherName - The folded slice's name.
 * @param keep - How many slices keep their own colour.
 * @returns The largest first, then Other when anything was folded.
 */
export function foldSlices(
  slices: readonly Slice[],
  otherName: string,
  keep = SLICE_COLOURS.length,
): Slice[] {
  const sorted = slices.filter((slice) => slice.value > 0).toSorted((a, b) => b.value - a.value);
  if (sorted.length <= keep + 1) return sorted;
  const rest = sorted.slice(keep).reduce((sum, slice) => sum + slice.value, 0);
  return [...sorted.slice(0, keep), { name: otherName, value: rest }];
}

/**
 * The tooltip's rows: each series' swatch, its label, and its value in money.
 *
 * @param config - The chart's series.
 * @param money - Writes the values.
 * @returns The tooltip element for `ChartTooltip`'s content.
 */
function moneyTooltip(config: ChartConfig, money: MoneyText) {
  return (
    <ChartTooltipContent
      formatter={(value, name, item) => (
        <div className="flex w-full items-center gap-2">
          <span
            aria-hidden
            className="size-2.5 shrink-0 rounded-[2px]"
            style={{ backgroundColor: item.color ?? (item.payload as { fill?: string }).fill }}
          />
          <span className="flex-1 text-muted-foreground">
            {config[String(name)]?.label ?? name}
          </span>
          <span className="font-medium tabular-nums">{money(Number(value))}</span>
        </div>
      )}
    />
  );
}

/**
 * A chart's frame: a summary naming it for screen readers, and the chart sized to its box.
 *
 * @param props - The frame.
 * @param props.config - The series.
 * @param props.summary - What the chart shows, in words.
 * @param props.className - Its height and anything else.
 * @param props.style - A height worked out from the data, where the class can't say it.
 * @param props.children - The recharts chart.
 */
function Frame({
  config,
  summary,
  className,
  style,
  children,
}: {
  readonly config: ChartConfig;
  readonly summary: string;
  readonly className: string;
  readonly style?: CSSProperties;
  readonly children: ReactElement;
}) {
  return (
    <div role="img" aria-label={summary}>
      <ChartContainer config={config} className={className} style={style}>
        {children}
      </ChartContainer>
    </div>
  );
}

/**
 * The planned-against-actual chart's height for so many categories: a row of two bars each, and room for the legend
 * and axis.
 *
 * @param rows - How many categories.
 * @returns The height, in pixels.
 */
export function barHeight(rows: number): number {
  return Math.max(160, rows * 44 + 64);
}

/**
 * Planned against actual by category (BUD-6, the Month page): a pair of horizontal bars per category, planned in slate
 * and actual in tangerine.
 *
 * @param props - The chart.
 * @param props.rows - Each category's name, planned, and actual, in minor units, in the order to show.
 * @param props.words - The words.
 * @param props.words.planned - The planned series' name.
 * @param props.words.actual - The actual series' name.
 * @param props.words.summary - What the chart shows, for screen readers.
 * @param props.money - Writes amounts.
 */
export function PlannedActualChart({
  rows,
  words,
  money,
}: {
  readonly rows: readonly {
    readonly name: string;
    readonly planned: number;
    readonly actual: number;
  }[];
  readonly words: { readonly planned: string; readonly actual: string; readonly summary: string };
  readonly money: MoneyText;
}) {
  const config = {
    planned: { label: words.planned, color: accent("slate") },
    actual: { label: words.actual, color: accent("tangerine") },
  } satisfies ChartConfig;
  return (
    <Frame
      config={config}
      summary={words.summary}
      className="aspect-auto w-full"
      // Each category takes a row of two bars; the legend and axis take the rest.
      style={{ height: barHeight(rows.length) }}
    >
      <BarChart
        data={[...rows]}
        layout="vertical"
        barGap={2}
        accessibilityLayer={false}
        margin={{ left: 0, right: 8 }}
      >
        <CartesianGrid horizontal={false} />
        <XAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => money(value)}
        />
        <YAxis type="category" dataKey="name" width={112} tickLine={false} axisLine={false} />
        <ChartTooltip cursor={false} content={moneyTooltip(config, money)} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="planned" fill="var(--color-planned)" radius={[0, 4, 4, 0]} />
        <Bar dataKey="actual" fill="var(--color-actual)" radius={[0, 4, 4, 0]} />
      </BarChart>
    </Frame>
  );
}

/**
 * Income against expenses by month (BUD-6, the Year page): paired columns, income in sky and expenses in tangerine.
 *
 * @param props - The chart.
 * @param props.months - Each month's short name, income, and expenses, in minor units.
 * @param props.words - The words.
 * @param props.words.income - The income series' name.
 * @param props.words.expenses - The expenses series' name.
 * @param props.words.summary - What the chart shows, for screen readers.
 * @param props.money - Writes amounts.
 */
export function IncomeExpensesChart({
  months,
  words,
  money,
}: {
  readonly months: readonly {
    readonly name: string;
    readonly income: number;
    readonly expenses: number;
  }[];
  readonly words: { readonly income: string; readonly expenses: string; readonly summary: string };
  readonly money: MoneyText;
}) {
  const config = {
    income: { label: words.income, color: accent("sky") },
    expenses: { label: words.expenses, color: accent("tangerine") },
  } satisfies ChartConfig;
  return (
    <Frame config={config} summary={words.summary} className="aspect-auto h-72 w-full">
      <BarChart data={[...months]} barGap={2} accessibilityLayer={false}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="name" tickLine={false} axisLine={false} />
        <YAxis
          width={72}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => money(value)}
        />
        <ChartTooltip cursor={false} content={moneyTooltip(config, money)} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="income" fill="var(--color-income)" radius={[4, 4, 0, 0]} />
        <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

/**
 * The running total left over through the year (BUD-6): one line in lavender over a zero line, stopping at the last
 * month with anything in it.
 *
 * @param props - The chart.
 * @param props.months - Each month's short name and running total in minor units, null past the last tracked month.
 * @param props.words - The words.
 * @param props.words.total - The line's name.
 * @param props.words.summary - What the chart shows, for screen readers.
 * @param props.money - Writes amounts.
 */
export function RunningLeftOverChart({
  months,
  words,
  money,
}: {
  readonly months: readonly { readonly name: string; readonly total: number | null }[];
  readonly words: { readonly total: string; readonly summary: string };
  readonly money: MoneyText;
}) {
  const config = { total: { label: words.total, color: accent("lavender") } } satisfies ChartConfig;
  return (
    <Frame config={config} summary={words.summary} className="aspect-auto h-60 w-full">
      <LineChart data={[...months]} accessibilityLayer={false} margin={{ top: 8, right: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="name" tickLine={false} axisLine={false} />
        <YAxis
          width={72}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => money(value)}
        />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip content={moneyTooltip(config, money)} />
        <Line
          dataKey="total"
          type="monotone"
          stroke="var(--color-total)"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
        />
      </LineChart>
    </Frame>
  );
}

/**
 * This month's spending against the plan's pace (DASH-3, Home's This month card, #1821): the running total spent to
 * today in tangerine, as the Month page's actual is, and the straight line to the month's plan dashed in slate. Small,
 * so it has no value axis: the summary and the tooltip give the amounts.
 *
 * @param props - The chart.
 * @param props.points - Each day's running total and pace, from day 0 (`paceLine`).
 * @param props.words - The words.
 * @param props.words.spent - The spending series' name.
 * @param props.words.plan - The pace's name.
 * @param props.words.summary - What the chart shows, for screen readers (`paceSummary`).
 * @param props.money - Writes amounts.
 * @param props.height - Its height, in CSS (the room the card measured, or a fixed one where it stacks).
 */
export function PaceChart({
  points,
  words,
  money,
  height,
}: {
  readonly points: readonly {
    readonly day: number;
    readonly spent: number | null;
    readonly plan: number | null;
  }[];
  readonly words: { readonly spent: string; readonly plan: string; readonly summary: string };
  readonly money: MoneyText;
  readonly height: string;
}) {
  const hasPlan = points.some((point) => point.plan !== null);
  const config = {
    spent: { label: words.spent, color: accent("tangerine") },
    ...(hasPlan ? { plan: { label: words.plan, color: accent("slate") } } : {}),
  } satisfies ChartConfig;
  const last = points.at(-1)?.day ?? 0;
  return (
    <Frame
      config={config}
      summary={words.summary}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <LineChart
        data={[...points]}
        accessibilityLayer={false}
        margin={{ top: 4, right: 8, left: 8 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          type="number"
          domain={[0, last]}
          ticks={[1, Math.ceil(last / 2), last]}
          tickLine={false}
          axisLine={false}
        />
        <YAxis hide domain={[0, "auto"]} />
        <ChartTooltip content={moneyTooltip(config, money)} />
        {hasPlan && <ChartLegend content={<ChartLegendContent />} />}
        {hasPlan && (
          <Line
            dataKey="plan"
            type="linear"
            stroke="var(--color-plan)"
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={false}
            activeDot={false}
          />
        )}
        <Line
          dataKey="spent"
          type="linear"
          stroke="var(--color-spent)"
          strokeWidth={2}
          dot={false}
          connectNulls={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
        />
      </LineChart>
    </Frame>
  );
}

/**
 * A slice's series key: its place, never its name.
 *
 * @param index - Its place, the largest first.
 * @returns The key, such as `slice-0`.
 */
function sliceKey(index: number): string {
  return `slice-${String(index)}`;
}

/**
 * The donut's series, keyed by place with each category's name as its label.
 *
 * SECURITY: a series key becomes a CSS custom property in the chart's style element (`chartCss`), and a category's name
 * is typed by any adult in the household, so a name with `}` in it would have styled another adult's Year page
 * (#1760). The name is only ever a label, rendered as React text.
 *
 * @param slices - The slices.
 * @param colourOf - Each slice's colour.
 * @returns The config.
 */
export function donutConfig(
  slices: readonly Slice[],
  colourOf: (slice: Slice, index: number) => string,
): ChartConfig {
  return Object.fromEntries(
    slices.map((slice, index) => [
      sliceKey(index),
      { label: slice.name, color: colourOf(slice, index) },
    ]),
  );
}

/** The donut's least height, in pixels, so it's never small beside the card's other charts (#1908). */
export const DONUT_MIN_SIZE = 320;

/** The donut's greatest height, in pixels, so a tall bar chart beside it doesn't make it overwhelm the page. */
const DONUT_MAX_SIZE = 480;

/**
 * Where the money went (BUD-6): a donut of spending by category, the largest five in the fixed order and the rest as
 * Other in slate, each slice parted from the next by the card's surface, with a legend naming each and its amount. It
 * fills its card (#1908): as tall as asked, within bounds, as wide as that allows, the legend beside it where the card
 * is wide (a size container) and under it where it's narrow.
 *
 * @param props - The chart.
 * @param props.slices - From {@link foldSlices}, the largest first, Other last.
 * @param props.otherName - Other's name, to give it slate.
 * @param props.summary - What the chart shows, in words.
 * @param props.money - Writes amounts.
 * @param props.height - How tall to draw it, in pixels, such as the bar chart's height for the same figures; held
 *   between 320 and 480.
 */
export function SpendingDonut({
  slices,
  otherName,
  summary,
  money,
  height = DONUT_MIN_SIZE,
}: {
  readonly slices: readonly Slice[];
  readonly otherName: string;
  readonly summary: string;
  readonly money: MoneyText;
  readonly height?: number;
}) {
  const size = Math.min(DONUT_MAX_SIZE, Math.max(DONUT_MIN_SIZE, height));
  const colourOf = (slice: Slice, index: number) =>
    accent(slice.name === otherName ? OTHER_COLOUR : (SLICE_COLOURS[index] ?? OTHER_COLOUR));
  const config = donutConfig(slices, colourOf);
  return (
    <div className="@container">
      <div className="flex flex-col items-center gap-4 @xl:flex-row @xl:gap-8">
        <Frame
          config={config}
          summary={summary}
          className="aspect-square w-full max-w-full shrink-0"
          style={{ height: size, maxWidth: size }}
        >
          <PieChart accessibilityLayer={false}>
            <ChartTooltip content={moneyTooltip(config, money)} />
            <Pie
              data={slices.map((slice, index) => ({
                ...slice,
                key: sliceKey(index),
                fill: colourOf(slice, index),
              }))}
              dataKey="value"
              nameKey="key"
              innerRadius="58%"
              stroke="var(--card)"
              strokeWidth={2}
            />
          </PieChart>
        </Frame>
        <ul aria-hidden className="flex w-full min-w-0 flex-col gap-1.5 text-body @xl:flex-1">
          {slices.map((slice, index) => (
            <li key={sliceKey(index)} className="flex items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-[2px]"
                style={{ backgroundColor: colourOf(slice, index) }}
              />
              <span className="min-w-0 flex-1 truncate">{slice.name}</span>
              <span className="tabular-nums text-text-muted">{money(slice.value)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The Sankey's spending colours, in turn: the member accents that aren't income's, the whole's, or left over's. */
const FLOW_COLOURS = [
  "tangerine",
  "lavender",
  "sunflower",
  "periwinkle",
  "orchid",
  "teal",
] as const;

/**
 * A Sankey node's colour: income in mint, the whole in slate, left over in sky, the shortfall in coral, and spending
 * categories in turn.
 *
 * @param node - The node.
 * @param spendingIndex - Its place among the spending categories.
 * @returns The colour, as a CSS variable.
 */
function flowColour(node: FlowNode, spendingIndex: number): string {
  if (node.kind === "income") return accent("mint");
  if (node.kind === "budget") return accent("slate");
  if (node.kind === "leftOver") return accent("sky");
  if (node.kind === "shortfall") return accent("coral");
  return accent(FLOW_COLOURS[spendingIndex % FLOW_COLOURS.length] ?? "slate");
}

/** What the Sankey's node renderer is handed on each node's payload, beside recharts' own layout. */
interface DrawnNode {
  readonly label: string;
  readonly fill: string;
  /** Whether its label goes before it, for the last column, so it stays inside the chart. */
  readonly labelBefore: boolean;
  /** Its place in the flows' nodes. */
  readonly index: number;
  /** Whether it has a tooltip, and so takes the keyboard. */
  readonly hasTip: boolean;
}

/** The node whose tooltip shows: its place, and where it sits in the chart. */
interface ActiveNode {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly before: boolean;
}

/**
 * The money's flows (BUD-6, the Month and Year pages): each income category into the whole, and the whole out to
 * each spending category and what's left over, or a shortfall flowing in when spending is more (`sankeyFlows`). Each
 * node is named with its amount beside it; names are React text, never a series key, as the donut's are (#1760).
 *
 * A node with details, such as a category's largest transactions (#1909), shows them in a tooltip on hover and on
 * keyboard focus: those nodes are tab stops, each named by its label and described by the tooltip while it shows, and
 * Escape or leaving the chart hides it (WCAG 1.4.13). The chart is a group named by its summary rather than an image,
 * so its nodes can be reached.
 *
 * @param props - The chart.
 * @param props.flows - From `sankeyFlows`, with at least one node.
 * @param props.nameOf - A node's name: a category's, or the whole's, left over's, or the shortfall's.
 * @param props.summary - What the chart shows, in words.
 * @param props.money - Writes amounts.
 * @param props.tipOf - A node's details for its tooltip, or null for none; no tooltips when left out.
 */
export function BudgetSankey({
  flows,
  nameOf,
  summary,
  money,
  tipOf,
}: {
  readonly flows: Flows;
  readonly nameOf: (node: FlowNode) => string;
  readonly summary: string;
  readonly money: MoneyText;
  readonly tipOf?: (node: FlowNode) => ReactNode;
}) {
  const tipId = useId();
  const [active, setActive] = useState<ActiveNode | null>(null);
  // Each spending category's place among them, for its colour in turn.
  const spendingIds = flows.nodes.flatMap((node) =>
    node.kind === "expense" ? [node.categoryId] : [],
  );
  const nodes = flows.nodes.map((node, index) => {
    const fill = flowColour(
      node,
      node.kind === "expense" ? spendingIds.indexOf(node.categoryId) : 0,
    );
    const tip = tipOf?.(node) ?? null;
    return {
      name: nameOf(node),
      label: `${nameOf(node)} ${money(node.value)}`,
      fill,
      labelBefore: node.kind === "expense" || node.kind === "leftOver",
      index,
      hasTip: tip !== null,
    };
  });
  const activeNode = active === null ? undefined : flows.nodes[active.index];
  const tip = activeNode === undefined ? null : (tipOf?.(activeNode) ?? null);
  // The tallest column sets the height: each node a line of type at least, with room between.
  const column = Math.max(
    flows.nodes.filter((node) => node.kind === "income" || node.kind === "shortfall").length,
    flows.nodes.filter((node) => node.kind === "expense" || node.kind === "leftOver").length,
  );
  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- hides the nodes' tooltip when the pointer leaves the chart, so the tooltip itself can be hovered, and on Escape from a node (WCAG 1.4.13); the nodes take the keyboard themselves
    <div
      role="group"
      aria-label={summary}
      className="relative"
      onMouseLeave={() => {
        setActive(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setActive(null);
      }}
    >
      <ChartContainer
        config={{}}
        className="aspect-auto w-full"
        style={{ height: Math.max(200, column * 36 + 40) }}
      >
        <Sankey
          data={{ nodes, links: flows.links.map((link) => ({ ...link })) }}
          nodePadding={16}
          nodeWidth={10}
          sort={false}
          margin={{ top: 8, bottom: 8, left: 8, right: 8 }}
          link={{ stroke: "var(--border)", strokeOpacity: 0.6 }}
          node={({ x, y, width, height, payload }) => {
            const drawn = payload as unknown as DrawnNode;
            const show = () => {
              setActive({ index: drawn.index, x, y, width, before: drawn.labelBefore });
            };
            const showing = active?.index === drawn.index;
            return (
              <g
                role="img"
                aria-label={drawn.label}
                aria-describedby={showing && tip !== null ? tipId : undefined}
                tabIndex={drawn.hasTip ? 0 : undefined}
                className="outline-none [&:focus-visible>rect]:stroke-ring [&:focus-visible>rect]:stroke-2"
                onMouseEnter={drawn.hasTip ? show : undefined}
                onFocus={drawn.hasTip ? show : undefined}
                onBlur={() => {
                  setActive(null);
                }}
              >
                <rect x={x} y={y} width={width} height={height} rx={2} fill={drawn.fill} />
                <text
                  x={drawn.labelBefore ? x - 6 : x + width + 6}
                  y={y + height / 2}
                  textAnchor={drawn.labelBefore ? "end" : "start"}
                  dominantBaseline="middle"
                  fontSize={12}
                  fill="var(--foreground)"
                >
                  {drawn.label}
                </text>
              </g>
            );
          }}
        />
      </ChartContainer>
      {active !== null && tip !== null && (
        // Beside the node, on the side away from its label: left of the last column, right of the others.
        <div
          id={tipId}
          role="tooltip"
          className="absolute z-10 w-72 max-w-[calc(100%-1rem)] rounded-card border border-border bg-popover p-3 text-caption text-popover-foreground shadow-md"
          style={
            active.before
              ? { top: active.y, right: `calc(100% - ${String(active.x)}px + 0.5rem)` }
              : { top: active.y, left: active.x + active.width + 8 }
          }
        >
          {tip}
        </div>
      )}
    </div>
  );
}
