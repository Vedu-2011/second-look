// For test runs only: the raw text of every AI answer. In pour test 5 some answers were thrown away as "not valid" and nobody could
// look at what they had said. `failed` marks the calls that failed, were asked again or said something beside the reading. The others
// are kept as well, because the reader also takes in half-broken answers. The live app does not use this: it never stores an answer.
// Only the body of the answer is kept, never a header, so no key can end up in the file.
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export type RawAnswer = { status: number; body: string } | { noAnswer: string };
type Kept = { at: string; call: string; failed?: true; error?: string; answers: RawAnswer[] };
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** One answer, taken as it was: the reading tool once, and not a word beside it. */
function clean(answer: RawAnswer): boolean {
  if (!("body" in answer) || answer.status !== 200) return false;
  try { const { content } = JSON.parse(answer.body) as { content: { type: string }[] }; return content.length === 1 && content[0].type === "tool_use"; }
  catch { return false; }
}

/** Listens to every AI answer from now on. `during` says which call an answer belongs to, also when many run at once. */
export function listenToAnswers(): { during: <T>(file: string, call: string, ask: () => Promise<T>, taken?: (value: T) => boolean) => Promise<T>; stop: () => void } {
  const real = globalThis.fetch, calls = new AsyncLocalStorage<RawAnswer[]>();
  globalThis.fetch = async (...request) => {
    const answers = calls.getStore();
    if (!answers) return real(...request);
    try {
      const response = await real(...request), copy = response.clone();
      answers.push(await copy.text().then((body) => ({ status: response.status, body }), (error) => ({ noAnswer: message(error) })));
      return response;
    } catch (error) { answers.push({ noAnswer: message(error) }); throw error; }
  };
  return {
    /** Adds a line to `file` for this call. `taken` says no to an answer the caller can't use. */
    async during(file, call, ask, taken = () => true) {
      const answers: RawAnswer[] = [];
      const keep = (failed: boolean, error?: string): void => {
        const line: Kept = { at: new Date().toISOString(), call, ...(failed ? { failed } : {}), ...(error === undefined ? {} : { error }), answers };
        mkdirSync(path.dirname(file), { recursive: true }); appendFileSync(file, `${JSON.stringify(line)}\n`);
      };
      let value;
      try { value = await calls.run(answers, ask); }
      catch (error) { if (answers.length) keep(true, message(error)); throw error; }
      if (answers.length) keep(answers.length > 1 || !clean(answers[0]) || !taken(value));
      return value;
    },
    stop() { globalThis.fetch = real; },
  };
}
