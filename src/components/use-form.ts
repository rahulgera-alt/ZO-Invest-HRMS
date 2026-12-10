"use client";
import { useState, useTransition, type FormEvent } from "react";

/**
 * Like useActionState, but submits via onSubmit so React does not reset the form after the
 * action runs: when the server returns an error, everything the person typed stays in place.
 */
export function useFormAction<S>(fn: (prev: S, fd: FormData) => Promise<S>, init: S) {
  const [state, setState] = useState<S>(init);
  const [pending, start] = useTransition();
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const r = await fn(state, fd);
      start(() => setState(r));
    });
  };
  return [state, onSubmit, pending] as const;
}
