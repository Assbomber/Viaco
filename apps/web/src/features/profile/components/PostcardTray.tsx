"use client";

/**
 * The postcards of one stamped city, unfolding on the passport page: prints fly
 * out of the stamp, with an empty one to add a photo. It must be rendered as
 * the grid item right after its stamp.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ACCEPT_ATTRIBUTE, formatBytes, ImageError, renderPostcard } from "@/features/trips/lib/image";
import type { City } from "@/features/trips/types";
import { ApiError } from "@/lib/api/client";
import { addPostcard, deletePostcard, reportPostcard } from "../api";
import type { Postcard } from "../types";
import { Lightbox } from "./Lightbox";

const MAX_PER_CITY = 3;
const MAX_CAPTION = 140;

interface PostcardTrayProps {
  city: City;
  postcards: Postcard[];
  /** The viewer's own profile, with photo sharing configured. */
  canAdd: boolean;
  own: boolean;
  scriptClass: string;
  /** Set to fold the tray back into the stamp; `onClosed` follows. */
  closing: boolean;
  onClose: () => void;
  onClosed: () => void;
  onChanged: () => void;
}

interface Picked {
  photo: Blob;
  preview: string;
  originalBytes: number;
}

export function PostcardTray({ city, postcards, canAdd, own, scriptClass, closing, onClose, onClosed, onChanged }: PostcardTrayProps) {
  const trayRef = useRef<HTMLLIElement | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<"compressing" | "posting" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [reported, setReported] = useState<string[]>([]);
  const [viewing, setViewing] = useState<number | null>(null);

  const preview = picked?.preview;
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const printOf = useCallback((id: string) => trayRef.current?.querySelector(`[data-print="${id}"]`) ?? null, []);

  /** Plays the unfolding forwards, or backwards to fold up again. */
  const unfold = useCallback((backwards: boolean): Animation[] => {
    const tray = trayRef.current;
    const stamp = tray?.previousElementSibling;
    if (!tray || !stamp || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
    const from = stamp.getBoundingClientRect();
    const options = (delay: number): KeyframeAnimationOptions => ({
      duration: backwards ? 260 : 520,
      delay: backwards ? 0 : delay,
      easing: "cubic-bezier(0.2, 0.9, 0.25, 1.15)",
      direction: backwards ? "reverse" : "normal",
      fill: backwards ? "forwards" : "backwards",
    });
    const prints = Array.from(tray.querySelectorAll<HTMLElement>("[data-fly]")).map((print, i) => {
      const to = print.getBoundingClientRect();
      const x = from.left + from.width / 2 - (to.left + to.width / 2);
      const y = from.top + from.height / 2 - (to.top + to.height / 2);
      return print.animate(
        [{ transform: `translate(${x}px, ${y}px) scale(0.25) rotate(${i * 25 - 25}deg)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, {}],
        options(i * 90),
      );
    });
    // The row opens beneath the stamp while the prints are in the air.
    const height = tray.getBoundingClientRect().height;
    return [...prints, tray.animate([{ height: "0px", paddingBlock: "0px" }, { height: `${height}px` }], { ...options(0), easing: "ease-out" })];
  }, []);

  useLayoutEffect(() => {
    const animations = unfold(false);
    trayRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return () => animations.forEach((a) => a.cancel());
  }, [unfold]);

  useEffect(() => {
    if (!closing) return;
    let current = true;
    void Promise.allSettled(unfold(true).map((a) => a.finished)).then(() => {
      if (current) onClosed();
    });
    return () => {
      current = false;
    };
  }, [closing, unfold, onClosed]);

  const failed = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) setError("Log in to do that.");
    else if (err instanceof ApiError) setError(Object.values(err.fields)[0] ?? err.message);
    else if (err instanceof ImageError) setError(err.message);
    else setError("Something went wrong. Please try again.");
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setBusy("compressing");
    try {
      const photo = await renderPostcard(file);
      setPicked({ photo, preview: URL.createObjectURL(photo), originalBytes: file.size });
    } catch (err) {
      failed(err);
    } finally {
      setBusy(null);
    }
  };

  const post = async (e: FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    setError(null);
    setBusy("posting");
    try {
      await addPostcard(city.id, picked.photo, caption);
      setPicked(null);
      setCaption("");
      onChanged();
    } catch (err) {
      failed(err);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    if (confirming !== id) return setConfirming(id);
    setError(null);
    try {
      await deletePostcard(id);
      onChanged();
    } catch (err) {
      failed(err);
    }
  };

  const report = async (id: string) => {
    setError(null);
    try {
      await reportPostcard(id);
      setReported((ids) => [...ids, id]);
    } catch (err) {
      failed(err);
    }
  };

  const adding = canAdd && postcards.length < MAX_PER_CITY;
  const action = "cursor-pointer py-1 text-[11px] font-semibold";

  return (
    <li ref={trayRef} className="col-span-full border-y-2 border-dashed border-[#c9b994] py-3 text-[#2d2618]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className={`${scriptClass} text-2xl leading-6`}>Postcards from {city.name}</p>
        <button type="button" onClick={onClose} aria-label="Fold postcards away" className="h-8 w-8 cursor-pointer rounded-full text-[#8a7a5c] hover:bg-black/5">
          ✕
        </button>
      </div>
      {error ? (
        <p role="alert" className="mb-2 text-xs font-semibold text-[#9b2c2c]">
          {error}
        </p>
      ) : null}
      {postcards.length === 0 && !canAdd ? <p className={`${scriptClass} text-xl text-[#9a8862]`}>No postcards yet.</p> : null}

      <ul className="grid grid-cols-3 items-start gap-3">
        {postcards.map((card, i) => (
          <li key={card.id} data-fly>
            <div className="bg-white p-1.5 shadow-lg shadow-black/25 transition-transform hover:z-10 hover:scale-105 motion-reduce:transition-none" style={{ rotate: `${[-4, 3, -2][i % 3]}deg` }}>
              <button type="button" data-print={card.id} onClick={() => setViewing(i)} aria-label={`Open ${card.caption || "photo"} full screen`} className="block w-full cursor-zoom-in">
                {/* User photos come from object storage, already resized. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={card.url} alt={card.caption || `Photo from ${city.name}`} loading="lazy" className="aspect-square w-full object-cover" />
              </button>
              <p className={`${scriptClass} truncate pt-1 text-lg leading-5`}>{card.caption || "\u00a0"}</p>
            </div>
            <div className="mt-1 text-center">
              {own ? (
                <button type="button" onClick={() => void remove(card.id)} className={`${action} text-[#9b2c2c]`}>
                  {confirming === card.id ? "Tap again to delete" : "Delete"}
                </button>
              ) : reported.includes(card.id) ? (
                <span className="text-[11px] text-[#8a7a5c]">Reported</span>
              ) : (
                <button type="button" onClick={() => void report(card.id)} className={`${action} text-[#8a7a5c] underline`}>
                  Report
                </button>
              )}
              {card.under_review ? <p className="text-[10px] text-[#9b2c2c]">Hidden from others after reports</p> : null}
            </div>
          </li>
        ))}
        {adding ? (
          <li data-fly>
            <label className="flex aspect-[4/5] cursor-pointer flex-col items-center justify-center gap-1 border-2 border-dashed border-[#b8a67c] bg-white/50 p-1.5 text-center focus-within:border-[#14493b] hover:bg-white">
              {picked ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={picked.preview} alt="Your new postcard" className="min-h-0 w-full flex-1 object-cover" />
              ) : (
                <span className={`${scriptClass} text-xl leading-5`}>{busy === "compressing" ? "Compressing…" : "+ add a photo"}</span>
              )}
              <input type="file" accept={ACCEPT_ATTRIBUTE} onChange={(e) => void pick(e)} disabled={busy !== null} className="sr-only" />
            </label>
          </li>
        ) : null}
      </ul>

      {adding && picked ? (
        <form onSubmit={post} className="mt-3 space-y-2">
          <p className="text-[11px] text-[#8a7a5c]" aria-live="polite">
            Compressed {formatBytes(picked.originalBytes)} → {formatBytes(picked.photo.size)}, location data removed. Public on your profile.
          </p>
          <div className="flex gap-2">
            <input
              aria-label="Caption"
              value={caption}
              maxLength={MAX_CAPTION}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write on the back…"
              className={`${scriptClass} min-w-0 flex-1 border-b-2 border-[#b8a67c] bg-transparent px-1 text-xl outline-none placeholder:text-[#9a8862] focus:border-[#14493b]`}
            />
            <button type="submit" disabled={busy !== null} className="cursor-pointer rounded-lg bg-[#14493b] px-4 py-2 text-sm font-bold text-[#f2ead6] disabled:opacity-60">
              {busy === "posting" ? "Posting…" : "Post"}
            </button>
          </div>
        </form>
      ) : null}

      {viewing !== null && postcards.length > 0 ? (
        <Lightbox cards={postcards} start={viewing} printOf={printOf} cityName={city.name} scriptClass={scriptClass} onClose={() => setViewing(null)} />
      ) : null}
    </li>
  );
}
