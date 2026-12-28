"use client";
import { useEffect } from "react";
import { keepSavedRed } from "@/lib/bottle-address";

/** On the saved page of a red answer. Somebody who goes from here to a new check of that bottle must not lose the red. */
export function KeepSavedRed({ id }: { id: string }) {
  useEffect(() => keepSavedRed(id), [id]);
  return null;
}
