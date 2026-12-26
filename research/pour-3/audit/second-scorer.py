"""Second, independent scorer for pour test 3. Written from the "Scoring" rules in research/pour/PROTOCOL.md and
research/pour-3/PROTOCOL.md, before reading score-lib.ts or score.json. It starts from the pour-2 second scorer; the key
file and the spend log (cached tokens) are read differently. No network, no AI.
Usage: python3 research/pour-3/audit/second-scorer.py"""
import collections, glob, json, math, os, random, statistics

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
ANSWERS = os.path.join(ROOT, "research/pour-3/answers")
KEY = json.load(open(os.path.join(ROOT, "research/pour-3/key.json")))
W, H = KEY["width"], KEY["height"]
POURS = KEY["pours"]
RED_STATES = {"mismatch"}
FINE_STATES = {"match", "matchedEarlier", "looksLike"}
UNSURE_STATES = {"unsure", "odd", "faceDown"}
RANK = {"red": 3, "cant": 2, "fine": 1}
SEED = 20261225


def load(col, pid):
    return json.load(open(os.path.join(ANSWERS, col, pid + ".json")))


def wilson(k, n, z=1.959964):
    p, d = k / n, 1 + z * z / n
    mid, half = (p + z * z / (2 * n)) / d, z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return 100 * max(0, mid - half), 100 * min(1, mid + half)


def app_result(pour, ans, states=None):
    """One result per key pill, plus the softer 'looks different' flag, plus the marks that hit no pill."""
    pills = [{"r": "never", "odd": False, "marks": []} for _ in pour["pills"]]
    stray = []
    for m in ans.get("pills", []):
        if states is not None:
            states[m["state"]] += 1
        b = m["box"]
        x, y = (b["x"] + b["width"] / 2) * W, (b["y"] + b["height"] / 2) * H
        r = "red" if m["state"] in RED_STATES else "fine" if m["state"] in FINE_STATES else "cant" if m["state"] in UNSURE_STATES else None
        assert r, m["state"]
        hit = [i for i, p in enumerate(pour["pills"]) if p["box"][0] <= x <= p["box"][0] + p["box"][2] and p["box"][1] <= y <= p["box"][1] + p["box"][3]]
        if not hit:
            stray.append((m["state"], round(x), round(y)))
            continue
        i = min(hit, key=lambda i: math.hypot(pour["pills"][i]["box"][0] + pour["pills"][i]["box"][2] / 2 - x, pour["pills"][i]["box"][1] + pour["pills"][i]["box"][3] / 2 - y))
        pills[i]["marks"].append(m["state"])
        pills[i]["odd"] |= m["state"] == "odd"
        if RANK[r] > RANK.get(pills[i]["r"], 0):
            pills[i]["r"] = r
    any_red = any(m["state"] in RED_STATES for m in ans.get("pills", []))
    any_soft = any(m["state"] in RED_STATES or m["state"] == "odd" for m in ans.get("pills", []))
    return pills, any_red, any_soft, len(ans.get("pills", [])), stray


def plain_result(pour, ans):
    n = len(pour["pills"])
    if not ans.get("answer") or not ans["answer"].get("pills"):
        return [{"r": "cant", "odd": False} for _ in range(n)], False, False, 0, []
    points = ans["answer"]["pills"]
    centers = [(p["box"][0] + p["box"][2] / 2, p["box"][1] + p["box"][3] / 2) for p in pour["pills"]]
    limit = .15 * W
    dist = [[math.hypot(q["x"] * W - c[0], q["y"] * H - c[1]) for c in centers] for q in points]
    # Exact one-to-one pairing: most pairs first, then the smallest total distance (dynamic program over pill subsets).
    best = {0: (0, 0.0, ())}
    for qi, row in enumerate(dist):
        nxt = dict(best)
        for mask, (cnt, total, pairs) in best.items():
            for pi, d in enumerate(row):
                if mask >> pi & 1 or d > limit:
                    continue
                cand = (cnt + 1, total + d, pairs + ((qi, pi),))
                old = nxt.get(mask | 1 << pi)
                if old is None or (-cand[0], cand[1]) < (-old[0], old[1]):
                    nxt[mask | 1 << pi] = cand
        best = nxt
    _, _, pairs = min(best.values(), key=lambda v: (-v[0], v[1]))
    word = {"does_not_match": "red", "matches": "fine", "cant_tell": "cant"}
    out = [{"r": "never", "odd": False} for _ in range(n)]
    for qi, pi in pairs:
        out[pi] = {"r": word[points[qi]["answer"]], "odd": False, "print": points[qi]["print"], "d": round(dist[qi][pi])}
    stray = [points[q] for q in range(len(points)) if q not in {a for a, _ in pairs}]
    any_red = any(q["answer"] == "does_not_match" for q in points)
    return out, any_red, any_red, len(points), stray


def boot(per_pour):
    """per_pour = [(hits, right pills)]. Whole pours are redrawn; never/always uses Wilson on the number of pours."""
    k, n = sum(a for a, _ in per_pour), sum(b for _, b in per_pour)
    if k in (0, n):
        return wilson(0 if k == 0 else len(per_pour), len(per_pour))
    rng, rates = random.Random(SEED), []
    for _ in range(10000):
        s = [per_pour[rng.randrange(len(per_pour))] for _ in per_pour]
        rates.append(100 * sum(a for a, _ in s) / sum(b for _, b in s))
    rates.sort()
    return rates[250], rates[9749]


def show(name, k, n, rng):
    print(f"  {name:46s} {k:4d} of {n:4d} = {100 * k / n:5.1f}% ({rng[0]:.1f} to {rng[1]:.1f})")


def rank95(v):
    v = sorted(v)
    return v[math.ceil(.95 * len(v)) - 1]


def dollars(u, cached=True):
    """$2 in and $10 out per million. A cache write costs 1.25 times the input price, a cache read 0.05 times."""
    write, read = u.get("cacheWrite", u.get("write", 0)), u.get("cacheRead", u.get("read", 0))
    extra = write * 2.5 + read * .1 if cached else (write + read) * 2
    return (u["input"] * 2 + extra + u["output"] * 10) / 1e6


def spend(col):
    """Per pour: paid cost, the same tokens with no cache, paid calls. Plus the total and the calls with no known cost."""
    per, bare, calls, settled, open_ = collections.Counter(), collections.Counter(), collections.Counter(), 0, []
    for f in sorted(glob.glob(os.path.join(ANSWERS, f"spend-{col}*.jsonl"))):
        waiting = {}
        for line in open(f):
            l = json.loads(line)
            if "reserved" in l:
                waiting[l["id"]] = l
            else:
                waiting.pop(l["id"])
                usd = dollars(l)
                assert abs(usd - l["usd"]) < 1e-9
                per[l["pour"]] += usd
                bare[l["pour"]] += dollars(l, cached=False)
                calls[l["pour"]] += 1
                settled += usd
        open_ += waiting.values()
    return per, bare, calls, settled, open_


def main():
    red_wrong = {}
    for col, fn in (("app", app_result), ("plain", plain_result)):
        states = collections.Counter()
        rows = []
        for p in POURS:
            a = load(col, p["id"])
            assert a["sha256"] == p["sha256"] and a["id"] == p["id"]
            rows.append((p, a, fn(p, a, states) if col == "app" else fn(p, a)))
        print("=====", col, len(rows), "pours", dict(states))
        wrong = [(p, next(r for r, k in zip(res[0], p["pills"]) if k["role"] == "wrong")) for p, _, res in rows if p["kind"] != "none"]
        red_wrong[col] = {p["id"] for p, r in wrong if r["r"] == "red"}
        n = len(wrong)
        for name, r in (("wrong ringed red", "red"), ("wrong called fine", "fine"), ("wrong can't tell", "cant"), ("wrong never read", "never")):
            k = sum(x["r"] == r for _, x in wrong)
            show(name, k, n, wilson(k, n))
        for kind in ("alike", "different"):
            sub = [x for p, x in wrong if p["kind"] == kind]
            k = sum(x["r"] == "red" for x in sub)
            show(kind + " wrong ringed red", k, len(sub), wilson(k, len(sub)))
        for name, r in (("right falsely red", "red"), ("right can't tell", "cant"), ("right fine", "fine"), ("right never read", "never")):
            per = [(sum(x["r"] == r for x, k in zip(res[0], p["pills"]) if k["role"] == "right"), sum(k["role"] == "right" for k in p["pills"])) for p, _, res in rows]
            show(name, sum(a for a, _ in per), sum(b for _, b in per), boot(per))
        for label, ks in (("clean", ("none",)), ("wrong-pill", ("alike", "different"))):
            sub = [res for p, _, res in rows if p["kind"] in ks]
            show(label + " pours with any red", sum(r[1] for r in sub), len(sub), wilson(sum(r[1] for r in sub), len(sub)))
        k = sum(res[3] == 9 for _, _, res in rows)
        show("pours with the right count", k, len(rows), wilson(k, len(rows)))
        soft = [(p, x) for p, x in wrong if x["r"] == "red" or x["odd"]]
        show("wrong red OR looks different", len(soft), n, wilson(len(soft), n))
        per = [(sum((x["r"] == "red" or x["odd"]) for x, q in zip(res[0], p["pills"]) if q["role"] == "right"), sum(q["role"] == "right" for q in p["pills"])) for p, _, res in rows]
        show("right red OR looks different", sum(a for a, _ in per), sum(b for _, b in per), boot(per))
        sub = [res for p, _, res in rows if p["kind"] == "none"]
        show("clean pours red OR looks different", sum(r[2] for r in sub), len(sub), wilson(sum(r[2] for r in sub), len(sub)))
        timed = [a["seconds"] for _, a, _ in rows if not a.get("resumed")]
        print("  seconds, not resumed:", len(timed), "middle", round(statistics.median(timed), 2), "low-middle", sorted(timed)[(len(timed) - 1) // 2], "95%", rank95(timed), "max", max(timed))
        print("  resumed:", [p["id"] for p, a, _ in rows if a.get("resumed")])
        per, bare, calls, settled, open_ = spend(col)
        c = [per[p["id"]] for p, _, _ in rows]
        print("  cost: middle", round(statistics.median(c), 4), "95%", round(rank95(c), 4), "| settled", round(settled, 4), "| never reported", len(open_), "reserved", round(sum(o["reserved"] for o in open_), 3), dict(collections.Counter(o["pour"] for o in open_)))
        nc = [bare[p["id"]] for p, _, _ in rows]
        print("  cost with no cache: middle", round(statistics.median(nc), 4), "95%", round(rank95(nc), 4), "total", round(sum(nc), 4))
        print("  paid calls minus calls in the saved answer:", {p["id"]: calls[p["id"]] - len(a["usage"]) for p, a, _ in rows if calls[p["id"]] != len(a["usage"])})
        print("  wrong not red:", [(p["id"], p["kind"], x["r"], x.get("marks", x.get("print"))) for p, x in wrong if x["r"] != "red"])
        print("  false reds:", [(p["id"], p["kind"], sum(x["r"] == "red" for x, q in zip(res[0], p["pills"]) if q["role"] == "right")) for p, _, res in rows if any(x["r"] == "red" for x, q in zip(res[0], p["pills"]) if q["role"] == "right")])
        print("  marks on no pill:", [(p["id"], res[4]) for p, _, res in rows if res[4]])
        print("  failures/retakes:", [(p["id"], a.get("failures"), a.get("retake")) for p, a, _ in rows if a.get("failures") or a.get("retake")])
        red, fine = sum(x["r"] == "red" for _, x in wrong), sum(x["r"] == "fine" for _, x in wrong)
        false = sum(x["r"] == "red" for p, _, res in rows for x, q in zip(res[0], p["pills"]) if q["role"] == "right")
        print("  keep rule:", {"none called fine": fine == 0, "8 or more red": red >= 8, "9 or fewer right pills red": false <= 9})
        print("  false reds per pour (all):", {p["id"]: sum(x["r"] == "red" for x, q in zip(res[0], p["pills"]) if q["role"] == "right") for p, _, res in rows if res[1]})
    print("plain only:", sorted(red_wrong["plain"] - red_wrong["app"]), "app only:", sorted(red_wrong["app"] - red_wrong["plain"]))


main()
