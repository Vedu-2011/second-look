import { TOOK_OUT } from "@/lib/bottle/unread";

/** With every answer after the person said that they took a pill nobody could read out of the bottle. `plain`: inside another card. */
export const TookOut = ({ plain = false }: { plain?: boolean }) =>
  <p className={plain ? "mt-4 text-lg font-semibold" : "rounded-[var(--radius-row)] bg-foil p-5 text-lg font-semibold"}>{TOOK_OUT}</p>;
