"use client";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/button";

// The one button on the first screen. Both results are rendered on the server from saved checks,
// so a tap swaps them at once: no upload, no AI call, no waiting.
export function HomeTry({ right, wrong }: { right: ReactNode; wrong: ReactNode }) {
  const [showWrong, setShowWrong] = useState(false);
  return (
    <>
      <Button size="lg" className="home-try-button" aria-controls="home-result" onClick={() => setShowWrong((v) => !v)}>
        {showWrong ? "Put the right pill back" : "Try the wrong pill"}
      </Button>
      <div id="home-result" className="home-result" aria-live="polite">
        <div key={showWrong ? "wrong" : "right"} className="home-result-inner">
          {showWrong ? wrong : right}
        </div>
      </div>
    </>
  );
}
