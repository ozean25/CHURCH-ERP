"use client";

import { useState, type InputHTMLAttributes } from "react";

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  id: string;
};

/**
 * A password field with a Show/Hide control, so people can check what they
 * typed (especially on phones) instead of retyping long passphrases.
 */
export function PasswordInput({ id, ...props }: PasswordInputProps) {
  const [isVisible, setIsVisible] = useState(false);
  return (
    <span className="password-input">
      <input
        {...props}
        autoCapitalize="none"
        autoCorrect="off"
        id={id}
        spellCheck={false}
        type={isVisible ? "text" : "password"}
      />
      <button
        aria-controls={id}
        aria-pressed={isVisible}
        className="password-toggle"
        disabled={props.disabled}
        onClick={() => setIsVisible((visible) => !visible)}
        type="button"
      >
        {isVisible ? "Hide" : "Show"}
        <span className="visually-hidden"> password</span>
      </button>
    </span>
  );
}
