import { SYSTEM_THEMES, THEME_NAMES, THEME_STORAGE_KEY, THEMES } from "./themes";

/**
 * Inline script for <head>: sets <html data-theme> from the saved choice (or
 * the device setting) before the first paint, so the page never flashes the
 * wrong theme. Kept tiny and dependency-free; the store (themeStore.ts)
 * takes over once the app is running.
 */
export const themeScript = `(function(){try{
var names=${JSON.stringify(THEME_NAMES)},sys=${JSON.stringify(SYSTEM_THEMES)},colors=${JSON.stringify(
  Object.fromEntries(THEME_NAMES.map((n) => [n, THEMES[n].browserColor]))
)};
var p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
var t=names.indexOf(p)>=0?p:sys[matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"];
var d=document.documentElement;d.dataset.theme=t;
if(names.indexOf(p)>=0){document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute("content",colors[t])})}
}catch(e){}})();`;
