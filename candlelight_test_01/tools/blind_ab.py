#!/usr/bin/env python3
"""Blind old-against-new comparison of two review_asset.py folders.

  python3 blind_ab.py make <old_review_dir> <new_review_dir> <test_dir> [--sheet ref.jpg]
  python3 blind_ab.py score <test_dir> answers1.json [answers2.json ...]

`make` puts each view side by side with the sides shuffled, and writes prompt.txt. Give a fresh agent only that folder and
prompt: no diff, no stats, no project notes. The answer key is written next to the folder, never inside it.
`score` counts wins per view and says how often luck alone would do as well.
After the blind test in EddizEge/photoskin (MIT); no code was copied.
"""
import argparse
import json
import random
import shutil
import sys
from math import comb
from pathlib import Path

from PIL import Image

PROMPT = """You are judging pairs of pictures of a 3D model. Open only the files in this folder:
{folder}
Do not open or list anything else, run commands or read notes.
{sheet}Each pair_NN.png shows two versions of one model from the same angle, A on the left and B on the right.
For each pair choose the better one ("A", "B" or "tie"). Name the worst visible fault of each and where it is.
Reply with JSON only:
{{"knew_the_project": false, "pairs": {{"pair_01": {{"better": "A", "fault_a": "...", "fault_b": "..."}}}}}}
"""


def make(a):
    names = sorted({p.name for p in a.old.glob("*.png")} & {p.name for p in a.new.glob("*.png")})
    if not names:
        sys.exit("the two folders share no views")
    if a.test.exists() and any(a.test.iterdir()):
        sys.exit(f"{a.test} is not empty")
    a.test.mkdir(parents=True, exist_ok=True)
    rng, key = random.SystemRandom(), {}
    rng.shuffle(names)
    for i, name in enumerate(names, 1):
        pair = [("old", a.old / name), ("new", a.new / name)]
        rng.shuffle(pair)
        ims = [Image.open(p).convert("RGB") for _, p in pair]
        h = min(im.height for im in ims)
        ims = [im.resize((round(im.width * h / im.height), h)) for im in ims]
        page = Image.new("RGB", (ims[0].width + ims[1].width + 12, h), "white")
        page.paste(ims[0], (0, 0))
        page.paste(ims[1], (ims[0].width + 12, 0))
        page.save(a.test / f"pair_{i:02d}.png")
        key[f"pair_{i:02d}"] = dict(view=name[:-4], A=pair[0][0], B=pair[1][0])
    sheet = ""
    if a.sheet:
        shutil.copy(a.sheet, a.test / f"reference{a.sheet.suffix}")
        sheet = f"reference{a.sheet.suffix} is what the model should look like. Closer to it is better.\n"
    (a.test / "prompt.txt").write_text(PROMPT.format(folder=a.test.resolve(), sheet=sheet))
    a.test.with_name(a.test.name + ".key.json").write_text(json.dumps(key, indent=1))
    print(f"{len(names)} pairs in {a.test}")


def score(a):
    key = json.loads(a.test.with_name(a.test.name + ".key.json").read_text())
    wins, views = dict(old=0, new=0, tie=0), {}
    for f in a.answers:
        text = f.read_text()
        ans = json.loads(text[text.index("{"):text.rindex("}") + 1])
        if ans.get("knew_the_project") is not False:
            print(f"{f} is not blind and was left out")
            continue
        if missing := key.keys() - ans["pairs"].keys():
            sys.exit(f"{f} skipped {sorted(missing)}")
        for pair, k in key.items():
            v = ans["pairs"][pair]
            won = k.get(v["better"], "tie")
            wins[won] += 1
            views.setdefault(k["view"], []).append(won)
            side = "fault_a" if k["A"] == "new" else "fault_b"
            print(f"{k['view']:20}{won:5} new: {v.get(side, '')}")
    n = wins["old"] + wins["new"]
    print(f"new {wins['new']}, old {wins['old']}, tie {wins['tie']}")
    if worse := [v for v, w in views.items() if w.count("old") > w.count("new")]:
        print(f"old still wins on: {', '.join(worse)}")
    if n < 8:
        print("fewer than 8 decided pairs: do not conclude anything")
    else:
        luck = sum(comb(n, k) for k in range(max(wins["old"], wins["new"]), n + 1)) / 2 ** n
        print(f"luck alone gives a split this one-sided {min(1, 2 * luck):.1%} of the time")
    sys.exit(wins["new"] <= wins["old"])


p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
s = p.add_subparsers(dest="do", required=True)
m = s.add_parser("make")
for n in ("old", "new", "test"):
    m.add_argument(n, type=Path)
m.add_argument("--sheet", type=Path)
c = s.add_parser("score")
c.add_argument("test", type=Path)
c.add_argument("answers", nargs="+", type=Path)
o = p.parse_args()
make(o) if o.do == "make" else score(o)
