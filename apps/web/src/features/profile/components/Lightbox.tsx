"use client";

/** One photo filling the screen, growing out of the print that was tapped. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Postcard } from "../types";

interface LightboxProps {
  cards: Postcard[];
  start: number;
  /** The print on the page, so the photo can grow from it and shrink back. */
  printOf: (id: string) => Element | null;
  cityName: string;
  scriptClass: string;
  onClose: () => void;
}

const TIMING: KeyframeAnimationOptions = { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

/** The transform that lays `element` over `target`. */
function onto(element: Element, target: Element): string {
  const a = element.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const x = b.left + b.width / 2 - (a.left + a.width / 2);
  const y = b.top + b.height / 2 - (a.top + a.height / 2);
  return `translate(${x}px, ${y}px) scale(${b.width / a.width})`;
}

const stillness = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Lightbox({ cards, start, printOf, cityName, scriptClass, onClose }: LightboxProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [index, setIndex] = useState(start);
  const card = cards[Math.min(index, cards.length - 1)];
  const step = (by: number) => setIndex((i) => (i + by + cards.length) % cards.length);

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  // Grow from the print, once the photo's size is known.
  const grown = useRef(false);
  useEffect(() => {
    const image = imageRef.current;
    if (grown.current || !image) return;
    grown.current = true;
    const print = printOf(card.id);
    if (!print || stillness()) return;
    image.style.visibility = "hidden";
    image
      .decode()
      .catch(() => {})
      .then(() => {
        image.style.visibility = "";
        image.animate([{ transform: onto(image, print) }, { transform: "none" }], TIMING);
      });
  }, [card.id, printOf]);

  const close = async () => {
    const image = imageRef.current;
    const print = printOf(card.id);
    if (image && print && !stillness()) {
      await image.animate([{ transform: "none" }, { transform: onto(image, print) }], { ...TIMING, duration: 240 }).finished;
    }
    onClose();
  };

  const arrow = "absolute top-1/2 flex h-12 w-12 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/10 text-2xl text-white hover:bg-white/20";

  return (
    <dialog
      ref={dialogRef}
      aria-label={`Photo from ${cityName}`}
      onCancel={(e) => {
        e.preventDefault();
        void close();
      }}
      // Browsers that close a dialog without asking (a second Escape) end up here.
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          void close();
        }
        if (e.key === "ArrowRight") step(1);
        if (e.key === "ArrowLeft") step(-1);
      }}
      onClick={(e) => {
        if (!(e.target as Element).closest("button, img")) void close();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/95 p-0 text-white backdrop:bg-black"
    >
      <div className="flex h-full flex-col items-center justify-center gap-3 p-4 sm:p-10">
        <div className="flex min-h-0 w-full flex-1 items-center justify-center">
          {/* User photos come from object storage, already resized. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={imageRef} src={card.url} alt={card.caption || `Photo from ${cityName}`} className="max-h-full max-w-full object-contain shadow-2xl" />
        </div>
        <p className={`${scriptClass} text-center text-3xl break-words`}>{card.caption}</p>
        <p className="font-mono-num text-xs tracking-widest text-white/60 uppercase">
          {cityName} · {new Date(card.created_at).toLocaleDateString("en-GB")}
          {cards.length > 1 ? ` · ${Math.min(index, cards.length - 1) + 1} / ${cards.length}` : ""}
        </p>
      </div>
      <button type="button" aria-label="Close" onClick={() => void close()} className="absolute top-3 right-3 h-11 w-11 cursor-pointer rounded-full bg-white/10 text-lg hover:bg-white/20">
        ✕
      </button>
      {cards.length > 1 ? (
        <>
          <button type="button" aria-label="Previous photo" onClick={() => step(-1)} className={`${arrow} left-3`}>
            ‹
          </button>
          <button type="button" aria-label="Next photo" onClick={() => step(1)} className={`${arrow} right-3`}>
            ›
          </button>
        </>
      ) : null}
    </dialog>
  );
}
