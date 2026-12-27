"use client";

import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts";
import { useResolvedTheme } from "@/lib/theme/themeStore";
import { MAP_THEMES } from "../lib/mapThemes";
import { tierHex } from "../lib/palettes";
import { useMapStore } from "../store/useMapStore";

interface ChartDatum {
  value: number;
  routeId: string;
  itemStyle: {
    borderRadius: [number, number, number, number];
    color: string;
  };
}

/** Apache ECharts horizontal bar chart displaying top & solo corridors; clicking a bar flies to the route. */
export function RouteVolumeChart() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const routes = useMapStore((s) => s.routes);
  const tierFilter = useMapStore((s) => s.tierFilter);
  const drawerOpen = useMapStore((s) => s.drawerOpen);
  const flyToRoute = useMapStore((s) => s.flyToRoute);
  const themeName = useResolvedTheme();

  const sampledRoutes = useMemo(() => {
    const active =
      tierFilter === "all" ? routes : routes.filter((route) => route.tier === tierFilter);
    const sorted = [...active].sort((a, b) => b.travelers - a.travelers);
    const top = sorted.slice(0, 6);
    const solo = sorted.find((route) => route.travelers === 1);
    if (solo && !top.some((route) => route.id === solo.id) && top.length >= 6) {
      top[5] = solo;
    }
    return top.reverse();
  }, [routes, tierFilter]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const instance = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = instance;

    instance.on("click", (params) => {
      const data = params.data as ChartDatum | undefined;
      if (!data?.routeId) return;
      const targetRoute = useMapStore
        .getState()
        .routes.find((route) => route.id === data.routeId);
      if (targetRoute) flyToRoute(targetRoute);
    });

    const observer = new ResizeObserver(() => {
      instance.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, [flyToRoute]);

  useEffect(() => {
    if (drawerOpen && chartRef.current) {
      const timer = setTimeout(() => {
        chartRef.current?.resize();
      }, 320);
      return () => clearTimeout(timer);
    }
  }, [drawerOpen]);

  useEffect(() => {
    const instance = chartRef.current;
    if (!instance) return;

    // Canvas can't use CSS classes: read the theme's tokens instead.
    const css = getComputedStyle(document.documentElement);
    const token = (name: string) => css.getPropertyValue(name).trim();
    const palette = MAP_THEMES[themeName].routes;

    instance.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: token("--raised"),
        borderColor: token("--glass-border"),
        textStyle: { color: token("--fg"), fontSize: 11 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { name?: string; value?: number } | undefined;
          if (!first) return "";
          return `<strong>${first.name ?? ""}</strong><br/>Travelers: <strong>${first.value ?? 0}</strong>`;
        },
      },
      grid: { top: 6, right: 26, bottom: 4, left: 86, containLabel: false },
      xAxis: { type: "value", show: false },
      yAxis: {
        type: "category",
        data: sampledRoutes.map(
          (route) => `${route.fromName.slice(0, 4)}→${route.toName.slice(0, 4)}`
        ),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: token("--fg-soft"),
          fontSize: 10,
          fontFamily: "JetBrains Mono, monospace",
        },
      },
      series: [
        {
          name: "Travelers",
          type: "bar",
          barWidth: 10,
          label: {
            show: true,
            position: "right",
            color: token("--fg-muted"),
            fontSize: 9,
            fontFamily: "JetBrains Mono, monospace",
          },
          data: sampledRoutes.map((route): ChartDatum => ({
            value: route.travelers,
            routeId: route.id,
            itemStyle: {
              borderRadius: [0, 6, 6, 0],
              color: tierHex(route.tier, palette),
            },
          })),
        },
      ],
    });
  }, [sampledRoutes, themeName]);

  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
          Travelers per Route
        </span>
        <span className="text-[10px] text-fg-muted/75">Click bar to fly</span>
      </div>
      <div className="rounded-xl border border-line/80 bg-canvas/75 p-2">
        <div ref={containerRef} className="h-44 w-full" />
      </div>
    </section>
  );
}
