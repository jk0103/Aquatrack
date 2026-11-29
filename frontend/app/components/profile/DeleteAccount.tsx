"use client";

import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { auth } from "@/app/lib/firebase";
import { deleteAccount } from "@/app/lib/trainingApi";

const DELETE_PHRASE = "DELETE MY ACCOUNT"; // must match the backend exactly

// Deleting the account is permanent and removes everything, so it needs the phrase typed
// out. The backend does the deleting; if it stops part way, the same button finishes it.
export function DeleteAccount() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await deleteAccount(typed);
    if (!res.ok) {
      setError(res.error);
      setBusy(false);
      return;
    }
    await signOut(auth).catch(() => {});
    router.replace("/login");
  }

  return (
    <section className="aq-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900">Delete your account</h2>
          <p className="text-sm text-slate-600">
            Permanent. Removes your sign-in, profile, videos, analyses and plans.
          </p>
        </div>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="min-h-10 rounded-full border border-slate-300 px-4 text-sm font-semibold text-slate-700 transition hover:border-red-300 hover:text-red-700 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
          >
            Delete my account…
          </button>
        )}
      </div>
      {open && (
        <div
          className="aq-pop mt-4 space-y-3 border-t border-slate-200 pt-4"
          role="group"
          aria-label="Confirm account deletion"
        >
          <p className="text-sm text-slate-600">
            This removes your sign-in, profile and goals, every uploaded video with its
            analyses, pose data and feedback, and all training plans, sessions and notes. It
            can&apos;t be undone. Copies in backups, if any exist in a deployed service,
            follow that service&apos;s retention policy.
          </p>
          <label className="block text-sm font-medium text-slate-700">
            Type {DELETE_PHRASE} to confirm
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              className="mt-1 block min-h-11 w-full max-w-sm rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:ring-4 focus:ring-sky-600/15 focus:outline-none"
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={remove}
              disabled={busy || typed !== DELETE_PHRASE}
              className="min-h-11 rounded-full bg-red-700 px-5 text-sm font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Deleting…" : "Delete everything permanently"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setTyped("");
                setError(null);
              }}
              className="min-h-11 rounded-full px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
            >
              Keep my account
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
