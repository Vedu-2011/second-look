"use client";
import { useEffect } from "react";
import { syncAddress } from "@/lib/bottle-address";

/** Links to other pages leave the end of the address behind, so it is looked at now and then, on every page. */
export function BottleAddressKeeper() {
  useEffect(() => {
    syncAddress();
    const again = setInterval(syncAddress, 400);
    window.addEventListener("popstate", syncAddress);
    return () => { clearInterval(again); window.removeEventListener("popstate", syncAddress); };
  }, []);
  return null;
}
