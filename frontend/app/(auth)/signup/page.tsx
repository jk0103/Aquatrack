"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword, updateProfile } from "firebase/auth";

import { INVITED_ONLY, RESTRICTED } from "@/app/lib/access";
import { FormError, PasswordField, SubmitButton, TextField } from "@/app/components/fields";
import { auth } from "@/app/lib/firebase";
import { authError } from "@/app/(auth)/authError";
import { useFormSubmit } from "@/app/lib/useFormSubmit";

const MIN_PASSWORD = 8;

export default function SignupPage() {
  return RESTRICTED ? <SignupClosed /> : <SignupForm />;
}

function SignupClosed() {
  return (
    <>
      <h1 className="text-4xl font-semibold tracking-tight text-slate-900">Sign-up is closed</h1>
      <p className="mt-4 text-sm text-slate-600">
        {INVITED_ONLY} New accounts can&apos;t be created here.
      </p>
      <p className="mt-8 text-center text-sm text-slate-600">
        <Link href="/login" className="font-semibold text-sky-700 hover:text-sky-900">
          Go to log in
        </Link>
      </p>
    </>
  );
}

function SignupForm() {
  const router = useRouter();
  const { error, pending, onSubmit } = useFormSubmit(async (form) => {
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");

    if (!name) return "Enter your name.";
    if (!/^\S+@\S+\.\S+$/.test(email)) return "Enter your email address, like you@example.com.";
    if (password.length < MIN_PASSWORD) {
      return `That password is too short. Use at least ${MIN_PASSWORD} characters.`;
    }
    if (password !== form.get("confirm")) return "The two passwords don't match. Type them again.";

    try {
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(user, { displayName: name });
    } catch (err) {
      return authError(err);
    }
    router.replace("/onboarding");
    return null;
  });

  return (
    <>
      <h1 className="text-4xl font-semibold tracking-tight text-slate-900">Create your account</h1>
      <p className="mt-1 text-sm text-slate-600">Free. An email and a password are all it takes.</p>

      <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
        <FormError message={error} />
        <TextField label="Name" name="name" autoComplete="name" placeholder="Your name" required />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          hint={`At least ${MIN_PASSWORD} characters`}
          minLength={MIN_PASSWORD}
          required
        />
        <PasswordField
          label="Confirm password"
          name="confirm"
          autoComplete="new-password"
          required
        />
        <SubmitButton pending={pending}>Create account</SubmitButton>
      </form>

      <p className="mt-6 text-center text-sm text-slate-600">
        Already have an account?{" "}
        <Link href="/login" className="tap-target font-semibold text-sky-700 hover:text-sky-900">
          Log in
        </Link>
      </p>
    </>
  );
}
