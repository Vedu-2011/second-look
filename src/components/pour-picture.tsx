/* eslint-disable @next/next/no-img-element */
import { isRedMode, MARKER_SYMBOL, markerState } from "@/lib/bottle/display";
import { layoutMarks, RING_PAD } from "@/lib/bottle/overlay";
import type { BottleResult } from "@/lib/bottle/types";
import { cn } from "@/lib/utils";

const WIDTH = 310, CHIP = 24; // the rings are laid out once at phone size, then scale with the picture
/** Share of the photo's height trimmed off, so the pills fill the picture. */
type Trim = { top: number; bottom: number };

/** A still picture of a saved whole-bottle check: the photo, with the rings our checker put on it. Nothing to tap. */
export function PourPicture({ result, photo, alt, trim, className }: { result: BottleResult; photo: string; alt: string; trim: Trim; className?: string }) {
  const { width, height } = result.image, size = { width: WIDTH, height: WIDTH * height / width };
  const red = isRedMode(result.pills);
  const marks = layoutMarks(result.pills.map((p) => ({ box: p.box, outline: p.outline, draw: true, chip: markerState(p, red) === "mismatch" })), size, CHIP);
  const x = (n: number) => `${n / size.width * 100}%`, y = (n: number) => `${n / size.height * 100}%`;
  const kept = 1 - trim.top - trim.bottom;
  return <div role="img" aria-label={alt} className={cn("relative w-full overflow-hidden bg-foil", className)} style={{ aspectRatio: `${width} / ${height * kept}` }}>
    <div className="absolute inset-x-0" style={{ top: `${-trim.top / kept * 100}%`, aspectRatio: `${width} / ${height}` }}>
      <img src={photo} alt="" width={width} height={height} className="absolute inset-0 h-full w-full" />
      {result.pills.map((pill, i) => {
        const { shape, chip } = marks[i], wrong = markerState(pill, red) === "mismatch", grow = 2 * (RING_PAD + (wrong ? 3 : 1.5));
        return shape && <div key={pill.number}>
          <span data-pour-ring={wrong ? "wrong" : "match"} style={{ left: x(shape.cx), top: y(shape.cy), width: x(shape.length + grow), height: y(shape.width + grow), transform: `translate(-50%, -50%) rotate(${shape.angle}rad)` }}
            className={cn("absolute rounded-full", wrong ? "border-[5px] border-mismatch shadow-[0_0_0_2px_white,0_0_18px_6px_rgb(214_40_40/0.45)]" : "border-[3px] border-match/55 opacity-70 shadow-[0_0_0_1.5px_#fff9]")} />
          {chip && <span style={{ left: x(chip.x), top: y(chip.y), width: CHIP, height: CHIP }} className="absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-mismatch font-mono text-[10px] leading-none font-bold tracking-tighter text-white shadow-[0_0_0_2px_white,0_1px_4px_#0004]"><span>{pill.number}{MARKER_SYMBOL.mismatch}</span></span>}
        </div>;
      })}
    </div>
  </div>;
}
