/**
 * Gráficos SVG livianos siguiendo la skill `dataviz`:
 *  - Paleta validada con validate_palette.js (#A8324F / #2F80C2, todas las pruebas OK).
 *  - Línea 2px con relleno al 10 %, columnas ≤ 24px con extremo redondeado de 4px.
 *  - Crosshair + tooltip en líneas, tooltip por barra en columnas; también con teclado.
 *  - Leyenda solo con 2 o más series; texto en tokens de texto, nunca en color de serie.
 *  - Vista de tabla siempre disponible.
 */
import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const SERIES_COLORS = ['#A8324F', '#2F80C2'] as const;

/** Columna de un período sin terminar: relleno tenue y borde punteado del color de la serie. */
const PARTIAL_BAR = (color: string) => ({ fill: color, fillOpacity: 0.3, stroke: color, strokeWidth: 1.5, strokeDasharray: '3 2' });
const GRID = '#E4E4E7';
const AXIS_TEXT = '#71717A';

export interface Series {
  key: string;
  label: string;
}

export interface ChartPoint {
  label: string; // etiqueta del eje X (ya formateada)
  /** Nombre completo para la tabla y el tooltip cuando la etiqueta del eje es un código (por ejemplo el SKU). */
  name?: string;
  /**
   * Período sin terminar o cortado por el rango ("Día en curso", "Semana incompleta").
   * La línea lo dibuja punteada con el punto hueco y la columna, tenue con borde punteado:
   * su valor no se compara con el resto.
   */
  partial?: string;
  values: Record<string, number>;
}

/**
 * Ancho del contenedor del gráfico. Usa una ref de callback: al pasar a "Ver tabla"
 * el contenedor se desmonta y al volver se crea otro, que hay que observar de nuevo.
 * (Con una ref fija se seguía midiendo el nodo viejo, desconectado: ancho 0 y sin gráfico.)
 */
function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

export function niceTicks(max: number, count = 4): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

function compact(n: number): string {
  return new Intl.NumberFormat('es-AR', { notation: n >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);
}

interface ChartFrameProps {
  title: string;
  description?: string;
  series: Series[];
  data: ChartPoint[];
  formatValue: (n: number) => string;
  children: ReactNode;
  legendShape: 'line' | 'rect';
  categoryLabel: string;
  /** Alto del área del gráfico: la tabla ocupa el mismo para que el panel no salte. */
  bodyHeight: number;
}

/** Texto del aviso de períodos sin terminar: "Día en curso: no se compara con los demás períodos." */
export function partialFootnote(data: ChartPoint[]): string | null {
  const notes = [...new Set(data.flatMap((d) => (d.partial ? [d.partial] : [])))];
  if (!notes.length) return null;
  const list = notes.map((n, i) => (i === 0 ? n : n.toLowerCase())).join(' y ');
  return `${list}: ${notes.length > 1 ? 'no se comparan' : 'no se compara'} con los demás períodos.`;
}

/**
 * Tramos de la línea: macizos entre períodos completos y punteados cuando
 * alguno de los dos extremos es un período sin terminar.
 */
export function lineSegments(partial: boolean[]): { from: number; to: number; dashed: boolean }[] {
  const out: { from: number; to: number; dashed: boolean }[] = [];
  for (let i = 0; i < partial.length - 1; i++) {
    const dashed = partial[i] || partial[i + 1];
    const last = out[out.length - 1];
    if (last && last.dashed === dashed && last.to === i) last.to = i + 1;
    else out.push({ from: i, to: i + 1, dashed });
  }
  return out;
}

function ChartFrame({ title, description, series, data, formatValue, children, legendShape, categoryLabel, bodyHeight }: ChartFrameProps) {
  const footnote = partialFootnote(data);
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  return (
    <figure className="min-w-0">
      {/* Sin flex-wrap: la descripción se ajusta en su columna y "Ver tabla" queda
          siempre arriba a la derecha, por larga que sea la descripción. */}
      <figcaption className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0 flex-1">
          <span className="text-[15px] font-semibold text-ink">{title}</span>
          {description && <span className="block text-[13px] text-zinc-600">{description}</span>}
          {series.length > 1 && (
            <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-graphite" aria-label="Referencias">
              {series.map((s, i) => (
                <li key={s.key} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={legendShape === 'line' ? 'h-0.5 w-3.5 rounded-full' : 'size-2.5 rounded-sm'}
                    style={{ background: SERIES_COLORS[i] }}
                  />
                  {s.label}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          className="no-print -mt-0.5 shrink-0 rounded-md px-2 py-1 text-[13px] text-zinc-600 underline-offset-2 hover:text-ink hover:underline"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((v) => !v)}
        >
          {showTable ? 'Ver gráfico' : 'Ver tabla'}
        </button>
      </figcaption>
      {showTable ? (
        <div
          id={tableId}
          className="overflow-auto px-4 pb-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
          style={{ height: bodyHeight }}
          tabIndex={0}
          role="region"
          aria-label={`${title}: tabla`}
        >
          <table className="w-full text-sm">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-line text-left text-xs text-zinc-600">
                <th scope="col" className="py-2 font-medium">{categoryLabel}</th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="py-2 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label} className="border-b border-line last:border-0">
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                    {d.name ?? d.label}
                    {d.name && <span className="block text-xs text-zinc-500">{d.label}</span>}
                    {d.partial && <span className="block text-xs text-zinc-500">{d.partial}</span>}
                  </th>
                  {series.map((s) => (
                    <td key={s.key} className="num py-1.5 text-right">
                      {formatValue(d.values[s.key] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div id={tableId}>{children}</div>
      )}
      {footnote && (
        <p className="flex items-center gap-1.5 px-4 pb-1 text-xs text-zinc-600">
          {!showTable &&
            (legendShape === 'line' ? (
              <svg width="18" height="8" aria-hidden="true" className="shrink-0">
                <line x1="2" y1="4" x2="16" y2="4" stroke={SERIES_COLORS[0]} strokeWidth="2" strokeDasharray="4 5" strokeLinecap="round" />
              </svg>
            ) : (
              <svg width="12" height="12" aria-hidden="true" className="shrink-0">
                <rect x="1" y="1" width="10" height="10" rx="2" {...PARTIAL_BAR(SERIES_COLORS[0])} />
              </svg>
            ))}
          {footnote}
        </p>
      )}
    </figure>
  );
}

function Tooltip({ x, y, width, point, series, formatValue }: {
  x: number;
  y: number;
  width: number;
  point: ChartPoint;
  series: Series[];
  formatValue: (n: number) => string;
}) {
  const left = Math.min(Math.max(x - 80, 4), Math.max(width - 168, 4));
  return (
    <div
      className="pointer-events-none absolute z-10 w-40 rounded-lg border border-line bg-white px-3 py-2 text-[13px] shadow-[var(--shadow-overlay)]"
      style={{ left, top: Math.max(y - 8, 0) }}
      role="status"
    >
      <div className="text-xs text-zinc-500">
        {point.name ?? point.label}
        {point.partial && ` · ${point.partial}`}
      </div>
      {series.map((s, i) => (
        <div key={s.key} className="mt-1 flex items-center gap-2">
          <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ background: SERIES_COLORS[i] }} />
          <span className="num font-semibold text-ink">{formatValue(point.values[s.key] ?? 0)}</span>
          {series.length > 1 && <span className="truncate text-zinc-500">{s.label}</span>}
        </div>
      ))}
    </div>
  );
}

const PAD = { top: 16, right: 16, bottom: 28, left: 52 };

interface ChartProps {
  title: string;
  description?: string;
  series: Series[];
  data: ChartPoint[];
  formatValue: (n: number) => string;
  height?: number;
  /** Encabezado de la primera columna en "Ver tabla" (por defecto "Período"). */
  categoryLabel?: string;
}

/**
 * Índices del eje X que llevan etiqueta: el primero, el último y uno cada
 * `every`, salvo los que quedarían pegados al último (se superpondrían).
 */
export function axisLabelIndices(count: number, every: number): Set<number> {
  const out = new Set<number>();
  const last = count - 1;
  for (let i = 0; i <= last; i += every) {
    if (i === 0 || last - i >= every) out.add(i);
  }
  if (last >= 0) out.add(last);
  return out;
}

export function LineChart({ title, description, series, data, formatValue, height = 220, categoryLabel = 'Período' }: ChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const max = useMemo(() => Math.max(0, ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0))), [data, series]);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const innerW = Math.max(width - PAD.left - PAD.right, 1);
  const innerH = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerW / 72))));
  const labeled = axisLabelIndices(data.length, labelEvery);
  const segments = useMemo(() => lineSegments(data.map((d) => Boolean(d.partial))), [data]);
  const footnote = partialFootnote(data);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!data.length) return;
    if (e.key === 'ArrowRight') setActive((a) => Math.min((a ?? -1) + 1, data.length - 1));
    else if (e.key === 'ArrowLeft') setActive((a) => Math.max((a ?? data.length) - 1, 0));
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  }

  return (
    <ChartFrame title={title} description={description} series={series} data={data} formatValue={formatValue} legendShape="line" categoryLabel={categoryLabel} bodyHeight={height + 8}>
      <div
        ref={ref}
        className="relative px-1 pb-2"
        tabIndex={0}
        role="img"
        aria-label={`${title}. ${footnote ? `${footnote} ` : ''}Usá las flechas para recorrer los valores.`}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        onPointerMove={(e) => {
          if (!data.length) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const px = e.clientX - rect.left - PAD.left;
          const i = Math.round((px / innerW) * (data.length - 1));
          setActive(Math.min(Math.max(i, 0), data.length - 1));
        }}
      >
        {width > 0 && (
          <svg width={width} height={height} className="block" aria-hidden="true">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT} className="num">
                  {compact(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) =>
              labeled.has(i) ? (
                <text key={d.label} x={x(i)} y={height - 8} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} fontSize={11} fill={AXIS_TEXT}>
                  {d.label}
                </text>
              ) : null,
            )}
            {series.map((s, si) => {
              const color = SERIES_COLORS[si];
              const pts = (a: number, b: number) =>
                Array.from({ length: b - a + 1 }, (_, k) => `${x(a + k)},${y(data[a + k].values[s.key] ?? 0)}`);
              return (
                <g key={s.key}>
                  {/* El relleno solo bajo los tramos completos: el período en curso no "cae" visualmente. */}
                  {si === 0 &&
                    segments
                      .filter((g) => !g.dashed)
                      .map((g) => (
                        <path
                          key={`area-${g.from}`}
                          d={`M${x(g.from)},${y(0)} L${pts(g.from, g.to).join(' L')} L${x(g.to)},${y(0)} Z`}
                          fill={color}
                          opacity={0.1}
                        />
                      ))}
                  {segments.map((g) => (
                    <polyline
                      key={`line-${g.from}`}
                      points={pts(g.from, g.to).join(' ')}
                      fill="none"
                      stroke={color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      strokeDasharray={g.dashed ? '4 5' : undefined}
                      data-partial={g.dashed || undefined}
                    />
                  ))}
                  {data.map((d, i) =>
                    d.partial ? (
                      <circle key={`partial-${i}`} cx={x(i)} cy={y(d.values[s.key] ?? 0)} r={4} fill="#fff" stroke={color} strokeWidth={2} />
                    ) : null,
                  )}
                </g>
              );
            })}
            {active !== null && data[active] && (
              <g>
                <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + innerH} stroke="#A1A1AA" strokeWidth={1} />
                {series.map((s, si) => (
                  <circle key={s.key} cx={x(active)} cy={y(data[active].values[s.key] ?? 0)} r={4} fill={SERIES_COLORS[si]} stroke="#fff" strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
        )}
        {active !== null && data[active] && (
          <Tooltip x={x(active)} y={PAD.top} width={width} point={data[active]} series={series} formatValue={formatValue} />
        )}
      </div>
    </ChartFrame>
  );
}

export function ColumnChart({ title, description, series, data, formatValue, height = 220, categoryLabel = 'Período' }: ChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const max = useMemo(() => Math.max(0, ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0))), [data, series]);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const innerW = Math.max(width - PAD.left - PAD.right, 1);
  const innerH = height - PAD.top - PAD.bottom;
  const band = innerW / Math.max(data.length, 1);
  const barW = Math.min(24, Math.max(4, (band * 0.7 - (series.length - 1) * 2) / series.length));
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerW / 56))));
  const labeled = axisLabelIndices(data.length, labelEvery);

  return (
    <ChartFrame title={title} description={description} series={series} data={data} formatValue={formatValue} legendShape="rect" categoryLabel={categoryLabel} bodyHeight={height + 8}>
      <div ref={ref} className="relative px-1 pb-2" onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={height} className="block" role="group" aria-label={title}>
            {ticks.map((t) => (
              <g key={t} aria-hidden="true">
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
                  {compact(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const groupW = series.length * barW + (series.length - 1) * 2;
              const x0 = PAD.left + i * band + (band - groupW) / 2;
              return (
                <g
                  key={d.label}
                  tabIndex={0}
                  role="img"
                  aria-label={`${d.name ? `${d.name} (${d.label})` : d.label}${d.partial ? `, ${d.partial.toLowerCase()}` : ''}: ${series.map((s) => `${s.label} ${formatValue(d.values[s.key] ?? 0)}`).join(', ')}`}
                  onPointerEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="group outline-none"
                >
                  <rect x={PAD.left + i * band} y={PAD.top} width={band} height={innerH} fill="transparent" />
                  {/* Indicador de foco de teclado con contraste suficiente (el borde gris de hover no llega a 3:1). */}
                  <rect
                    x={PAD.left + i * band + 1}
                    y={PAD.top}
                    width={band - 2}
                    height={innerH}
                    fill="none"
                    strokeWidth={2}
                    rx={4}
                    className="stroke-transparent group-focus-visible:stroke-ink"
                  />
                  {series.map((s, si) => {
                    const v = d.values[s.key] ?? 0;
                    const h = Math.max((v / top) * innerH, v > 0 ? 1 : 0);
                    const bx = x0 + si * (barW + 2);
                    const by = PAD.top + innerH - h;
                    const r = Math.min(4, h, barW / 2);
                    return (
                      <path
                        key={s.key}
                        d={`M${bx},${by + h} V${by + r} Q${bx},${by} ${bx + r},${by} H${bx + barW - r} Q${bx + barW},${by} ${bx + barW},${by + r} V${by + h} Z`}
                        {...(d.partial ? PARTIAL_BAR(SERIES_COLORS[si]) : { fill: SERIES_COLORS[si] })}
                        opacity={active === null || active === i ? 1 : 0.55}
                        data-partial={d.partial ? true : undefined}
                      />
                    );
                  })}
                  {active === i && (
                    <rect x={PAD.left + i * band + 1} y={PAD.top} width={band - 2} height={innerH} fill="none" stroke="#A1A1AA" strokeWidth={1} rx={4} />
                  )}
                  {labeled.has(i) && (
                    <text x={PAD.left + i * band + band / 2} y={height - 8} textAnchor="middle" fontSize={11} fill={AXIS_TEXT} aria-hidden="true">
                      {d.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        {active !== null && data[active] && (
          <Tooltip x={PAD.left + active * band + band / 2} y={PAD.top} width={width} point={data[active]} series={series} formatValue={formatValue} />
        )}
      </div>
    </ChartFrame>
  );
}

/** Barra horizontal de proporción para rankings dentro de tablas. */
export function InlineMeter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-wine-50" role="presentation" aria-label={label}>
      <div className={cn('h-full rounded-full')} style={{ width: `${pct}%`, background: SERIES_COLORS[0] }} />
    </div>
  );
}
