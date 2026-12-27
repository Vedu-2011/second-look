# What each part of the green gate costs, from a flags replay (18-replay-flags.mts). Free.
#   python3 scripts/pour-test/19-gate-cost.py <replay folder>
import collections as C, json, sys
for s in ("pour-4", "pour-5"):
    pours = {p["id"]: p for p in json.load(open(f"research/{s}/key.json"))["pours"]}
    any_, only, bottle, alone, ends, held, sizes = C.Counter(), C.Counter(), C.Counter(), C.Counter(), C.Counter(), C.Counter(), 0
    for id, p in sorted(pours.items()):
        r = json.load(open(f"{sys.argv[1]}/app/{id}.json")); proof = r.get("proof") or {"pills": [], "bottle": ["retake"]}
        clean = all(q["role"] == "right" for q in p["pills"])
        for q in proof["pills"]:
            m = q["missing"]; any_.update(m)
            if len(m) == 1: only[m[0]] += 1
            if not m: any_["proven"] += 1
        if clean:
            sizes += 1; bottle.update(proof["bottle"]); ends[r.get("decision", "retake")] += 1; held[str(r.get("held"))] += 1
            if len(proof["bottle"]) == 1: alone[proof["bottle"][0]] += 1
            unfit = [x["missing"] for x in proof["pills"] if x["missing"]]
            print(" ", id, r.get("decision"), "held" if r.get("held") else "", proof["bottle"], f"{len(proof['pills'])-len(unfit)}/{len(p['pills'])} proven", dict(C.Counter(k for m in unfit for k in m)))
    print(s, "\n  pills lacking:", dict(any_.most_common()), "\n  lacking only that:", dict(only), "\n  clean pours:", sizes, dict(ends), "held", dict(held), "lacking", dict(bottle), "only", dict(alone))
