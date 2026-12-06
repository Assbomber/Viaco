"use client";

import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts";
import { PALETTE as palette } from "../lib/palettes";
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

    instance.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "rgba(7, 11, 20, 0.94)",
        borderColor: "rgba(52, 211, 153, 0.35)",
        textStyle: { color: "#F8FAFC", fontSize: 11 },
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
          color: "#F8FAFC",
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
            color: "#94A3B8",
            fontSize: 9,
            fontFamily: "JetBrains Mono, monospace",
          },
          data: sampledRoutes.map((route): ChartDatum => ({
            value: route.travelers,
            routeId: route.id,
            itemStyle: {
              borderRadius: [0, 6, 6, 0],
              color:
                route.tier === "heavy"
                  ? palette.hexHeavy
                  : route.tier === "medium"
                    ? palette.hexMedium
                    : palette.hexLight,
            },
          })),
        },
      ],
    });
  }, [sampledRoutes]);

  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          Travelers per Route
        </span>
        <span className="text-[10px] text-[#94A3B8]/75">Click bar to fly</span>
      </div>
      <div className="rounded-xl border border-[#1E293B]/80 bg-[#070B14]/75 p-2">
        <div ref={containerRef} className="h-44 w-full" />
      </div>
    </section>
  );
}
