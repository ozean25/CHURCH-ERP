"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signInPath } from "../auth-navigation";

/** "Sign in" that returns to this page afterwards. */
export function SignInAgainLink({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <Link className={className} href={signInPath(pathname)}>
      Sign in
    </Link>
  );
}
