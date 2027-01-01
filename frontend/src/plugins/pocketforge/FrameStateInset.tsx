/**
 * Compact frame-state raster for the DSO evidence grid.
 *
 * Rows are independent state flaggers; columns are time-compressed capture
 * frames. A square wave reads as alternating high/low holds with narrow
 * transition strokes, while severe undersampling loses hold structure and
 * fills the migration/unresolved rows. The raster is deliberately small and
 * bounded: it is an evidence inset, not a second oscilloscope.
 */
import { useMemo } from "react";
import { POKIT_PRO_ANALOG_BANDWIDTH_HZ, type AliasLane } from "./samplingValidity";
import {
  compressFrameStatePlanes,
  type FrameState,
  type WaveformFrameAnalysis,
} from "./waveformFrameStates";

const ROWS: Array<{ state: FrameState; label: string; color: string; name: string }> = [
  { state: "high-hold", label: "H", color: "var(--fob-green)", name: "high hold" },
  { state: "low-hold", label: "L", color: "var(--fob-blue)", name: "low hold" },
  { state: "rising", label: "↗", color: "var(--fob-accent)", name: "rising" },
  { state: "falling", label: "↘", color: "var(--fob-yellow)", name: "falling" },
  { state: "unresolved", label: "?", color: "var(--fob-red)", name: "unresolved" },
  { state: "quiet", label: "·", color: "var(--fob-text-dim)", name: "quiet" },
];

export function FrameStateInset({ analysis, aliasLanes = [], bandwidthHz = POKIT_PRO_ANALOG_BANDWIDTH_HZ, width = 180, columns = 128, rowHeight = 8 }: {
  analysis: WaveformFrameAnalysis;
  aliasLanes?: AliasLane[];
  bandwidthHz?: number;
  width?: number;
  columns?: number;
  rowHeight?: number;
}) {
  const compressed = useMemo(
    () => compressFrameStatePlanes(analysis.states, columns),
    [analysis.states, columns],
  );
  if (!compressed.highHold.length) return null;

  const labelWidth = 15;
  const rasterWidth = width - labelWidth - 3;
  const rasterHeight = ROWS.length * rowHeight;
  const aliasHeight = aliasLanes.length ? 13 : 0;
  const svgHeight = rasterHeight + aliasHeight;
  const cellWidth = rasterWidth / columns;
  const stats = analysis.stats;
  const title = [
    `frame-state evidence — time compressed to ${columns} columns`,
    `stable holds ${(stats.stableHoldFraction * 100).toFixed(1)}%`,
    `transitions ${(stats.transitionFraction * 100).toFixed(1)}%`,
    `unresolved ${(stats.unresolvedFraction * 100).toFixed(1)}%`,
    `median step ${(stats.medianStepRatio * 100).toFixed(0)}% of amplitude`,
    "rows: high hold, low hold, rising, falling, unresolved, quiet",
    aliasLanes.length ? `alias comb: ${aliasLanes.length} lanes inside the nominal bandwidth; the measured baseband lane is orange, not acquitted` : "no frequency lock: no alias comb",
  ].join("\n");

  return (
    <div
      className="absolute bottom-2 right-2 z-10 rounded border border-fob-border/60 bg-fob-bg/85 px-1.5 py-1 shadow-md backdrop-blur-sm cursor-help"
      title={title}
    >
      <svg width={width} height={svgHeight} className="block" role="img" aria-label="frame-state evidence raster">
        {ROWS.map((row, rowIndex) => (
          <g key={row.state}>
            <text
              x={1}
              y={rowIndex * rowHeight + rowHeight - 1.5}
              fontSize={6.5}
              fill="var(--fob-text-dim)"
              fontFamily="monospace"
            >
              {row.label}
            </text>
            <line
              x1={labelWidth}
              y1={(rowIndex + 1) * rowHeight - 0.5}
              x2={width - 2}
              y2={(rowIndex + 1) * rowHeight - 0.5}
              stroke="currentColor"
              strokeOpacity={0.08}
              strokeWidth={0.5}
            />
          </g>
        ))}
        {ROWS.map((row, rowIndex) => {
          const key = row.state === "high-hold" ? "highHold"
            : row.state === "low-hold" ? "lowHold"
              : row.state as "rising" | "falling" | "unresolved" | "quiet";
          return Array.from(compressed[key]).map((bit, column) => bit ? (
            <rect
              key={`${row.state}-${column}`}
              x={labelWidth + column * cellWidth}
              y={rowIndex * rowHeight + 0.5}
              width={Math.max(0.75, cellWidth + 0.05)}
              height={rowHeight - 1}
              fill={row.color}
              opacity={row.state === "quiet" ? 0.35 : 0.88}
            />
          ) : null);
        })}
        {aliasLanes.length > 0 && (
          <g>
            <text
              x={1}
              y={rasterHeight + 9}
              fontSize={6.5}
              fill="var(--fob-text-dim)"
              fontFamily="monospace"
            >
              Hz
            </text>
            <line
              x1={labelWidth}
              y1={rasterHeight + 5.5}
              x2={width - 2}
              y2={rasterHeight + 5.5}
              stroke="currentColor"
              strokeOpacity={0.16}
              strokeWidth={0.6}
            />
            {aliasLanes.map((lane) => {
              const x = labelWidth + Math.min(1, lane.frequencyHz / bandwidthHz) * rasterWidth;
              const measured = lane.family === "direct" && lane.order === 0;
              return (
                <rect
                  key={`${lane.family}-${lane.order}-${lane.frequencyHz}`}
                  x={Math.max(labelWidth, Math.min(width - 3, x - 0.75))}
                  y={rasterHeight + 1.5}
                  width={measured ? 2 : 1.25}
                  height={8}
                  fill={measured ? "var(--fob-accent)" : "var(--fob-blue)"}
                  opacity={measured ? 0.95 : 0.72}
                />
              );
            })}
          </g>
        )}
      </svg>
      <div className="mt-0.5 text-center text-[9px] leading-tight text-fob-text-dim">
        frame states — hold {(stats.stableHoldFraction * 100).toFixed(0)}% · trans {(stats.transitionFraction * 100).toFixed(0)}%{aliasLanes.length ? ` · ${aliasLanes.length} Hz lanes` : ""}
      </div>
    </div>
  );
}
