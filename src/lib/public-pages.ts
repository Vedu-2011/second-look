import { POUR_SAMPLE } from "@/lib/pour-sample";
import { SAMPLES } from "@/lib/samples";

/** Every page meant to be found by search engines. Results, print pages and the style page are not. */
export const PUBLIC_PAGES = ["/", "/check", "/type", "/samples", POUR_SAMPLE.path, ...SAMPLES.map(({ scenario }) => `/samples/${scenario.id}`), "/research", "/sources", "/privacy"];
