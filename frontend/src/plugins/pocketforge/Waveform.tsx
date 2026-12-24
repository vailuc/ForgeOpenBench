import { useEffect, useRef, useCallback } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

interface WaveformProps {
  xs: number[];
  ys: number[];
  xLabel?: string;
  yLabel?: string;
  height?: number;
  windowSize?: number;
  xMin?: number;
  xMax?: number;
  /** Fixed Y-axis window [min, max]. null/undefined = auto-scale to the data. */
  yRange?: [number, number] | null;
  onPlotReady?: (plot: uPlot) => void;
  onPlotDestroy?: () => void;
  _mode?: "roll" | "sweep";
  drawHistory?: (u: uPlot) => void;
  /** uPlot plugins, read once when the plot is created. */
  plugins?: uPlot.Plugin[];
}

export function Waveform({
  xs,
  ys,
  xLabel = "Time",
  yLabel = "Value",
  // Fixed plot height in px. When omitted, the plot fills its container's
  // height (minus the legend) and follows window resizes.
  height,
  windowSize,
  xMin,
  xMax,
  yRange,
  onPlotReady,
  onPlotDestroy,
  drawHistory,
  plugins,
}: WaveformProps) {
  const ref = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  // Read by the Y range function on every re-range (the roll/sweep loops
  // re-set the X scale each frame, which re-ranges an auto Y axis).
  const yRangeRef = useRef<[number, number] | null>(yRange ?? null);
  const zoomRef = useRef(1);
  const panRef = useRef(0);
  const isDraggingRef = useRef(false);
  const lastXRef = useRef(0);

  useEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    const MIN_HEIGHT = 150;
    const plotSize = () => {
      const legend = plotRef.current?.root.querySelector(".u-legend") as HTMLElement | null;
      const legendH = legend?.offsetHeight ?? 40;
      return {
        width: el.clientWidth,
        height: height ?? Math.max(MIN_HEIGHT, el.clientHeight - legendH),
      };
    };
    const opts: uPlot.Options = {
      ...plotSize(),
      scales: {
        x: {
          time: false,
          ...(xMin !== undefined && xMax !== undefined ? { min: xMin, max: xMax } : {}),
        },
        y: {
          range: (_u, dataMin, dataMax) => {
            if (yRangeRef.current) return yRangeRef.current;
            if (dataMin == null || dataMax == null) return [0, 1];
            return uPlot.rangeNum(dataMin, dataMax, 0.1, true);
          },
        },
      },
      axes: [
        { label: xLabel, stroke: "#a3a3a3", grid: { stroke: "#1a3a3a" }, ticks: { stroke: "#404040" } },
        { label: yLabel, stroke: "#a3a3a3", grid: { stroke: "#1a3a3a" }, ticks: { stroke: "#404040" } },
      ],
      series: [
        {},
        { label: yLabel, stroke: "#00e5a0", width: 2, points: { show: false } },
      ],
      cursor: {
        drag: { setScale: false },
      },
      hooks: drawHistory ? { draw: [drawHistory] } : undefined,
      plugins: plugins ?? [],
    };
    const plot = new uPlot(opts, [xs, ys], el);
    plotRef.current = plot;
    onPlotReady?.(plot);
    // Re-measure now that the real legend height is known.
    plot.setSize(plotSize());

    const ro = new ResizeObserver(() => {
      const size = plotSize();
      if (size.width > 0 && (size.width !== plot.width || size.height !== plot.height)) {
        plot.setSize(size);
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      plot.destroy();
      onPlotDestroy?.();
      plotRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, xLabel, yLabel, drawHistory]);

  useEffect(() => {
    if (!plotRef.current) return;
    if (xMin !== undefined && xMax !== undefined) {
      plotRef.current.setScale("x", { min: xMin, max: xMax });
      plotRef.current.setData([xs, ys]);
    } else if (windowSize && xs.length > windowSize) {
      const start = xs.length - windowSize;
      plotRef.current.setData([xs.slice(start), ys.slice(start)]);
      zoomRef.current = 1;
      panRef.current = 0;
    } else {
      const n = xs.length;
      if (n === 0) return;
      const zoom = zoomRef.current;
      const pan = panRef.current;
      const viewSize = Math.max(1, Math.round(n / zoom));
      let start = Math.max(0, Math.min(n - viewSize, Math.round(pan * n)));
      let end = Math.min(n, start + viewSize);
      if (end - start < 1) { end = start + 1; }
      plotRef.current.setData([xs.slice(start, end), ys.slice(start, end)]);
    }
  }, [xs, ys, windowSize, xMin, xMax]);

  // Apply a Y-mode change immediately: re-setting X to its current window makes
  // uPlot re-run the Y range function without touching the visible X span.
  const yLo = yRange?.[0];
  const yHi = yRange?.[1];
  useEffect(() => {
    yRangeRef.current = yLo !== undefined && yHi !== undefined ? [yLo, yHi] : null;
    const plot = plotRef.current;
    if (!plot) return;
    const { min, max } = plot.scales.x;
    if (min != null && max != null) plot.setScale("x", { min, max });
  }, [yLo, yHi]);

  const hasFixedScale = xMin !== undefined && xMax !== undefined;

  const onWheel = useCallback((e: React.WheelEvent) => {
    if (windowSize !== undefined || hasFixedScale) return;
    if (e.cancelable) e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    zoomRef.current = Math.max(1, Math.min(100, zoomRef.current * delta));
    if (plotRef.current && xs.length > 0) {
      const n = xs.length;
      const zoom = zoomRef.current;
      const pan = panRef.current;
      const viewSize = Math.max(1, Math.round(n / zoom));
      let start = Math.max(0, Math.min(n - viewSize, Math.round(pan * n)));
      let end = Math.min(n, start + viewSize);
      if (end - start < 1) { end = start + 1; }
      plotRef.current.setData([xs.slice(start, end), ys.slice(start, end)]);
    }
  }, [windowSize, xs, ys, hasFixedScale]);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (windowSize !== undefined || hasFixedScale) return;
    isDraggingRef.current = true;
    lastXRef.current = e.clientX;
  }, [windowSize, hasFixedScale]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDraggingRef.current || windowSize !== undefined || hasFixedScale) return;
    const dx = e.clientX - lastXRef.current;
    lastXRef.current = e.clientX;
    const n = xs.length;
    if (n === 0) return;
    const zoom = zoomRef.current;
    const viewSize = Math.max(1, Math.round(n / zoom));
    panRef.current = Math.max(0, Math.min(1, panRef.current - dx / (n * 0.5)));
    const start = Math.max(0, Math.min(n - viewSize, Math.round(panRef.current * n)));
    const end = Math.min(n, start + viewSize);
    if (plotRef.current) {
      plotRef.current.setData([xs.slice(start, end), ys.slice(start, end)]);
    }
  }, [windowSize, xs, ys, hasFixedScale]);

  const onMouseUp = useCallback(() => {
    isDraggingRef.current = false;
  }, []);

  return (
    <div
      ref={ref}
      className={height === undefined ? "w-full h-full overflow-hidden" : "w-full"}
      onWheel={onWheel}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
      style={{ cursor: !hasFixedScale && windowSize === undefined ? "grab" : "default" }}
    />
  );
}
