"use client";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/button";

// The one button on the first screen. Both results are rendered on the server from saved checks,
// so a tap swaps them at once: no upload, no AI call, no waiting.
export function HomeTry({ right, wrong, rightText, wrongText }: { right: ReactNode; wrong: ReactNode; rightText: string; wrongText: string }) {
  const [showWrong, setShowWrong] = useState(false);
  const [spoken, setSpoken] = useState(""); // Read out once per tap, and only the answer.
  const swap = () => { setSpoken(showWrong ? rightText : wrongText); setShowWrong(!showWrong); };
  return (
    <>
      <Button size="lg" className="home-try-button" aria-controls="home-result" onClick={swap}>
        {showWrong ? "Put the right pill back" : "Try the wrong pill"}
      </Button>
      <p role="status" className="sr-only">{spoken}</p>
      <div id="home-result" className="home-result">
        <div key={showWrong ? "wrong" : "right"} className="home-result-inner">
          {showWrong ? wrong : right}
        </div>
      </div>
    </>
  );
}
