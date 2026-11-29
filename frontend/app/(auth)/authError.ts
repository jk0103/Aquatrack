import { describeFirebaseError } from "@/app/lib/firebase";

// What went wrong when logging in or signing up, and what to do about it. Firebase does not
// say whether the email or the password was wrong, and neither does this.
export function authError(err: unknown): string {
  switch ((err as { code?: string })?.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Incorrect email or password. Check both and try again.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Log in instead.";
    case "auth/invalid-email":
      return "That email address doesn't look right. Check it and try again.";
    default:
      return describeFirebaseError(err);
  }
}
