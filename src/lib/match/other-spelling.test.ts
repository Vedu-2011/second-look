// The same print, written down another way by the reader. All FDA prints here are real ones. The second half matters more: a
// print that is really another one must stay apart, or a wrong pill could be called fine.
import { describe, expect, it } from "vitest";
import { cleanPillReading } from "@/lib/ai/clean-pill";
import { foreignPrint } from "@/lib/bottle/ai-flag";
import { readsWholePrint } from "@/lib/bottle/green-gate";
import { hasOtherMark, hasStrangeMark, pointDiffers } from "@/lib/bottle/print-proof";
import { compareImprint } from "./imprint";

const whole = (raw: string, sides: string[]): boolean => {
  const { result, partial, requiresExact } = compareImprint(raw, sides, false);
  return result === "exact" && !partial && !requiresExact && !foreignPrint(sides, [raw]) && !hasOtherMark(raw, "", sides) && !hasStrangeMark(raw, sides) && !pointDiffers(raw, "", sides);
};

describe("the record's own print in another spelling", () => {
  it.each<[string, string[]]>([
    ["WAR;2;1;2", ["WAR", "2½"]], ["WAR;2;1;2", ["WAR | 2 1/2"]], ["WAR;7;1;2", ["7½", "WAR"]],
    ["G;0522", ["G 0522 G 0522"]], ["G;0522", ["G0522 G0522 G0522"]],
    ["RDY;320", ["RDY", "3 | 20"]], ["RDY;320", ["3|20", "RDY"]],
    ["GG977", ["977 GG"]], ["GG977", ["GG", "977"]], ["GG977", ["977", "GG"]],
    ["832;BM05", ["832", "BMO5"]], ["832;BM05", ["BMO5 832"]],
    ["DANDAN5059", ["DAN DAN", "5059"]], ["DANDAN5059", ["5059", "DAN DAN"]],
    ["RP;10", ["RP 10 on white cap half; logo on blue body"]], ["RP;10", ["RP10 with logo on blue half"]],
  ])("%s read as %j", (raw, sides) => { expect(whole(raw, sides)).toBe(true); });

  it("one side of a print the FDA glued together is not a strange print, and not the whole one either", () => {
    expect(readsWholePrint("DANDAN5059", ["DAN DAN", "5059"])).toBe(true); expect(readsWholePrint("DANDAN5059", ["5059"])).toBe(false); expect(foreignPrint(["5059"], ["DANDAN5059"])).toBe(false);
    expect(readsWholePrint("DANDAN5059", ["DAN DAN"])).toBe(false); expect(foreignPrint(["DAN DAN"], ["DANDAN5059"])).toBe(false);
  });
  it("a note about where the print is isn't an unclear answer", () => {
    expect(cleanPillReading({ imprintSides: ["RP10 on white cap half"], colors: [], shape: "capsule" })).not.toHaveProperty("unclear");
    expect(cleanPillReading({ imprintSides: ["ONE ON TOP"], colors: [], shape: "capsule" })).toHaveProperty("unclear", true);
  });
});

describe("another print stays another print", () => {
  it.each<[string, string[]]>([
    ["WAR;2", ["WAR", "2½"]], ["WAR;2;1;2", ["WAR", "12½"]], ["WAR;2;1;2", ["WAR", "2"]], ["WAR;2;1;2", ["WAR", "2¼"]], ["WAR;2;1;2", ["WAR", "7½"]], ["G;12", ["G", "12½"]], ["G;12", ["G", "½"]],
    ["93;2263", ["93 93 2263"]], ["G;12", ["G 12 G 12"]], ["G;0522", ["G 0522 G 0523"]], ["G;0522", ["G 0522 G"]], ["0522", ["0522 052"]], ["11", ["1111"]],
    ["G;12", ["G", "1|2"]], ["RDY;320", ["RDY", "3/20"]], ["RDY;320", ["RDY", "3.20"]], ["RDY;320", ["RDY", "3 | 2"]], ["RDY;320", ["RDY", "32 | 1"]], ["93;11", ["1193"]],
    ["GG977", ["977"]], ["GG977", ["977 G"]], ["GG977", ["779 GG"]], ["GG977", ["977 GG 5"]],
    ["B50", ["850"]], ["850", ["B50"]], ["I2", ["O2"]], ["10", ["IO"]], ["M10", ["M1O"]], ["832;BM05", ["BMO5"]], ["832;BM05", ["832", "8MO5"]], ["832;BM05", ["B32", "BMO5"]], ["832;BM05", ["882", "BMO5"]], ["1000;A0", ["1OOO", "AO"]],
    ["DANDAN5059", ["5050"]], ["DANDAN5059", ["DAN", "5059"]], ["DANDAN5059", ["505"]], ["L484", ["484"]], ["IP190", ["190"]], ["DANDAN5059", ["TEVA", "5059"]],
    ["RP;10", ["RP 10 ON BLUE HALF"]], ["RP;10", ["RP 10 on teva half"]], ["RP;10", ["RP 10 on white 5 half"]], ["G;12", ["G 12 *"]], ["G;12", ["G 12 +"]], ["G;12", ["G", "12 #"]],
  ])("%s is not %j", (raw, sides) => { expect(whole(raw, sides)).toBe(false); });

  it("and a piece, short or long, is never the whole print", () => {
    for (const [raw, side] of [["DANDAN5059", "505"], ["DANDAN5059", "5050"], ["MYLAN;184", "184"], ["L484", "484"], ["IP190", "190"], ["93;2263", "93"], ["832;BM05", "BMO5"]] as const) expect(readsWholePrint(raw, [side]), `${raw} ${side}`).toBe(false);
  });
});
