"use client";

import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { CityPicker } from "@/features/trips/components/CityPicker";
import { Field, FieldError, inputClass } from "@/features/trips/components/formParts";
import type { City } from "@/features/trips/types";
import { ApiError } from "@/lib/api/client";
import { saveProfile, saveWishlist } from "../api";
import { PACES, TRAVEL_STYLES, type Pace, type Profile } from "../types";

const MAX_BIO = 300;
const MAX_WISHLIST = 20;

interface EditProfileDialogProps {
  profile: Profile;
  onClose: () => void;
  onSaved: () => void;
}

/** Mounted only while open, so the fields always start from the saved profile. */
export function EditProfileDialog({ profile, onClose, onSaved }: EditProfileDialogProps) {
  const [bio, setBio] = useState(profile.bio);
  const [homeCity, setHomeCity] = useState<City | null>(profile.home_city);
  const [languages, setLanguages] = useState(profile.languages.join(", "));
  const [styles, setStyles] = useState(profile.travel_styles);
  const [pace, setPace] = useState<Pace>(profile.pace);
  const [wishlist, setWishlist] = useState<City[]>(profile.wishlist.map((w) => w.city));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFields({});
    try {
      await saveProfile({
        bio,
        home_city_id: homeCity?.id ?? null,
        languages: languages.split(","),
        travel_styles: styles,
        pace,
      });
      await saveWishlist(wishlist.map((c) => c.id));
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save your profile.");
      if (err instanceof ApiError) setFields(err.fields);
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit profile"
      description="What other travelers see before they ride with you."
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary px-4 py-2.5 text-sm font-semibold">
            Cancel
          </button>
          <button type="submit" form="edit-profile" disabled={saving} className="btn btn-primary px-5 py-2.5 text-sm font-bold">
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form id="edit-profile" onSubmit={submit} className="space-y-4">
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <Field label="About you" htmlFor="profile-bio" error={fields.bio}>
          <textarea
            id="profile-bio"
            rows={3}
            maxLength={MAX_BIO}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className={inputClass}
          />
        </Field>

        <Field label="Home city" htmlFor="profile-home" error={fields.home_city_id}>
          <CityPicker id="profile-home" value={homeCity} onChange={setHomeCity} placeholder="Where are you based?" />
        </Field>

        <Field label="Languages (comma separated)" htmlFor="profile-languages" error={fields.languages}>
          <input
            id="profile-languages"
            value={languages}
            onChange={(e) => setLanguages(e.target.value)}
            placeholder="English, Hindi"
            className={inputClass}
          />
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-fg-secondary">Trips you enjoy</legend>
          <div className="flex flex-wrap gap-2">
            {Object.entries(TRAVEL_STYLES).map(([id, label]) => {
              const on = styles.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setStyles(on ? styles.filter((s) => s !== id) : [...styles, id])}
                  className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    on ? "border-emerald-500/60 bg-emerald-500/15 text-accent-soft" : "border-line text-fg-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <FieldError id="profile-styles-error" message={fields.travel_styles} />
        </fieldset>

        <Field label="Travel pace" htmlFor="profile-pace" error={fields.pace}>
          <select id="profile-pace" value={pace} onChange={(e) => setPace(e.target.value as Pace)} className={inputClass}>
            <option value="">Not set</option>
            {Object.entries(PACES).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Where I want to go next" htmlFor="profile-wishlist" error={fields.city_ids}>
          {wishlist.length < MAX_WISHLIST ? (
            <CityPicker
              id="profile-wishlist"
              value={null}
              onChange={(city) => {
                if (city && !wishlist.some((c) => c.id === city.id)) setWishlist([...wishlist, city]);
              }}
              placeholder="Add a dream destination"
            />
          ) : (
            <p className="text-xs text-fg-muted">You can save up to {MAX_WISHLIST} places.</p>
          )}
          {wishlist.length > 0 ? (
            <ul className="mt-2 flex flex-wrap gap-2">
              {wishlist.map((city) => (
                <li key={city.id}>
                  <button
                    type="button"
                    onClick={() => setWishlist(wishlist.filter((c) => c.id !== city.id))}
                    aria-label={`Remove ${city.name}`}
                    className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs text-fg-secondary hover:border-rose-500/50"
                  >
                    {city.name} ✕
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </Field>
      </form>
    </Modal>
  );
}
