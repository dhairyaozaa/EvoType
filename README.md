# EvoType

A browser game visualising the **Infinite Monkey Theorem** through a live genetic algorithm. Named monkeys type randomly every generation. The fittest survive, breed, and mutate. Watch evolution find your phrase.

---

## How to Play

Open `index.html` in any modern browser. No server, no install, no dependencies.

### Setup

| Option | What it does |
|---|---|
| **Target phrase** | The string the monkeys are trying to evolve (max 40 chars, uppercase) |
| **Population** | 4–60 monkeys. More monkeys = more genetic diversity = faster convergence, but busier screen |
| **Base speed** | How long each generation's typing animation lasts (3s / 6s / 10s) |

### In-Game

Each generation flows through three phases:

1. **TYPING** — Every monkey types their genome character by character in real time. Green = correct. Red = wrong. Blue cursor = current position. Watch each card fill up simultaneously.

2. **SCORING** — All genomes snap to final colours. An overlay shows the generation number, chars matched, delta since last gen, and which monkey is leading. The best match bar at the top updates.

3. **BREEDING** — Dead monkeys fade out. Survivors breed via single-point crossover and mutate into the next generation. Elites (top 12%) carry over unchanged with a ⭐ badge. The best monkey gets a 👑.

The **speed multiplier** (1× / 5× / 10× / 20×) compresses the timing of all three phases proportionally. You can change it mid-generation — progress is preserved seamlessly.

---

## How the Algorithm Works

### Fitness
Each genome scores exactly **one point per character that matches the target at the same position**. No partial credit, no streak bonuses — this forces the GA to solve all positions simultaneously through recombination rather than one at a time.

### Selection — Top 2 Only
Every generation, the population is sorted by fitness. **Only the top 2 monkeys breed.** There's no tournament, no random sampling of the wider population — the #1 and #2 monkeys are the sole parents for the entire next generation. This is a deliberately simple, elitist selection strategy: it produces a genuinely branching family tree (every monkey has exactly two parents: that generation's #1 and #2), and it converges fast because the whole population is descended from only the best genetic material available at each step.

### Crossover — Single-Point
The two parents are sliced at a random position. Each child gets the left side of parent #1 and the right side of parent #2:

```
Parent #1:  THE QUICK BROWN FOX
Parent #2:  XYZ WRQNG ZXXXX YYY
               ↑ cut point
Child:      THE QUICK ZXXXX YYY
```

Every child in the generation runs this crossover independently with its own random cut point and its own random mutations, so siblings from the exact same two parents still diverge from each other.

### Mutation — Adaptive Rate
Every character in a child has a small random chance of being replaced by a random character from the charset. The rate adapts based on how close the current champion is to the target:

- **Far from target (0% match):** 8% mutation per character — aggressive exploration
- **Close to target (80% match):** ~2.4% — fine-tuning, not destroying
- **Very close (95%+):** ~1.35% — minimal noise

Early generations are chaotic and fast-moving; later generations converge carefully.

### The Champion Never Regresses
The #1 monkey (by fitness) is always carried into the next generation completely unchanged, alongside the fresh crossover children. This guarantees the best genome ever found can never be lost to an unlucky batch of mutations — fitness only ever goes up or stays flat, never down.

### A Little Bit Smarter — Self-Correction
20% of the time, a freshly bred child gets one small "double-check": a random character is tried against a replacement, measured with the exact same fitness function the game already uses everywhere else. If the swap helps (or doesn't hurt), it's kept; if it makes things worse, it's undone. This isn't a magic fix — most attempts are neutral (the position was already wrong and stays wrong) and only occasionally flip a character to correct — but happening every generation, it compounds into a noticeably faster convergence (roughly 30–50% fewer generations in testing) without trivializing the game. The **SELF-FIXES** stat in the sidebar shows how many of these double-checks actually improved a child versus how many were tried.

### Breaking Through Plateaus — Hypermutation
Sometimes evolution genuinely gets stuck: the population converges around a fitness level and every child looks almost identical to the last, because with only 2 parents breeding and a low mutation rate at high fitness, the odds of randomly guessing an unfound character (out of ~42 possible) are low. If the best fitness hasn't improved for **15 generations in a row**, the game temporarily boosts the mutation rate 4× until something breaks through — a classic technique called triggered hypermutation. A pulsing **🔥 HYPERMUTATION** badge appears next to the stage indicator whenever this is active, so you can see when the monkeys are "trying harder." Tested via simulation: this doesn't change the average case much, but meaningfully shortens the worst-case stalls (the runs that would otherwise drag on far longer than normal).

### Unique Names, Every Time
Every monkey — whether from the first random generation or bred a thousand generations later — gets its own name from an 80-name pool, assigned once at birth and never inherited. Two monkeys never share a name unless the pool has fully cycled (in which case a `-2`, `-3`, etc. suffix is added). This means the family tree shows real individuals at every branch, not the same name copied down through every generation.

### Why it works
Each generation, crossing over the top 2 combines their best partial solutions. If #1 nailed the first half of the phrase and #2 nailed the second half, a lucky crossover point produces a child that's better than either parent. Because only the top 2 ever breed, good sub-sequences compound quickly — the tradeoff is less genetic diversity than a full-population tournament GA, which is exactly what keeps the family tree small and literally exactly a binary tree.

---

## Family Tree

When a monkey reaches the target, the **VIEW FAMILY TREE** button on the win screen reveals the winner's last **10 real generations**, one row per generation, winner at the top.

**Why every generation has exactly two parents:** only the top 2 monkeys breed each round, so every single monkey in the game is the child of exactly two individuals — that generation's #1 and #2. Because of this, there are only ever at most 2 distinct "ancestor slots" at any given generation number, no matter how large the population is.

**Why it's rows, not a branching tree diagram:** an earlier version of this feature walked backward through each monkey's own parent pointers, which seemed like a natural way to build a tree — but it was broken in practice. A champion that holds the #1 spot unbeaten for 50 generations keeps the exact same identity the whole time, so its parent pointers never update; walking that chain jumped straight from the champion to whoever bred it originally, however long ago, silently skipping entire stretches of the run. A single tree could show generation 177, then jump straight to generation 150, then 136, missing everything in between. The fix was to stop trying to reconstruct history from parent pointers and instead just record, every single generation, who the top 2 were — then walk that log backward. Every row is now guaranteed to be exactly one real generation apart from its neighbor.

Each row shows that generation's top 1–2 monkeys (2 if a new pair bred that generation, 1 if the reigning champion held both slots). The tree stops early if it reaches generation 1 (the true starting population) before 10 rows, or shows a note if generation history wasn't available further back.

Each card shows:
- The real generation number
- A ROOT / CHAMPION / CHILD / WINNER badge
- The monkey's own unique name — never inherited from a parent
- Its genome colored against the target (green = correct, red = wrong)
- Its fitness at that point

---

## Controls

| Control | Action |
|---|---|
| **1× / 5× / 10× / 20×** | Live speed multiplier — change anytime |
| **✕** | Quit to menu |
| **PLAY AGAIN** | Return to setup with current settings |
| **SAME SETTINGS** | Immediately restart with same phrase and population |

### Mobile
On screens narrower than 640px, the sidebar collapses into three bottom tabs:
- **🐒 MONKEYS** — the main generation grid
- **📊 STATS** — fitness history, population heatmap, live stats
- **📋 LOG** — per-generation evolution log

---

## Fixes in this version

**Latest — three real bugs fixed:**
- **Family tree was silently skipping generations.** It walked backward through each monkey's own parent pointers, but a long-reigning champion's pointers never update while it's undefeated — so the "10 generation" tree could actually jump 27+ generations in a single hop, showing a handful of lineage events scattered across the whole run instead of 10 sequential generations. Rebuilt around a proper generation-history log recorded every single generation, so each row in the tree is now guaranteed to be exactly one real generation apart from the next. Verified via simulation: a 177-generation run now produces exactly rows for GEN 177, 176, 175, ... 168 — perfectly sequential.
- **Start-screen background was still getting clipped.** A previous fix made it `position: fixed`, which should be enough — except an ancestor further up (`#s-menu`, via an inherited `overflow` rule) still clipped it during painting, a well-known CSS gotcha where an ancestor's overflow clips fixed-position descendants regardless of their own positioning. Fixed by removing the clipping ancestor and moving scroll responsibility onto the inner content instead, so the background now genuinely can't be clipped by anything.
- **Added stagnation-triggered hypermutation** to address monkeys visibly "stalling" and repeating the same near-identical guesses for long stretches once fitness gets fairly high. If the best fitness hasn't improved for 15 generations, mutation rate temporarily quadruples until something breaks through — a pulsing 🔥 badge shows when this is active. Tested via simulation: doesn't change the average much, but meaningfully shortens worst-case stalls.

**Earlier — monkeys are a little smarter:**
- Added a small self-correction mechanic: 20% of newly bred children get one random character double-checked against the fitness function, keeping the change if it helps and reverting if it hurts. Verified via simulation across three test phrases: roughly 30–50% fewer generations to converge on average, without making the game trivially fast.

**Earlier still:**
- **Family tree now shows exactly 10 generations of lineage**, following the dominant (fitter) parent as a spine with the other parent branching off at each level — instead of a shallow 2–3 level tree.
- **Start-screen background fixed properly.** It was `position: absolute` inside a scrollable container, sized only to one viewport's height — if the menu content ever needed to scroll, the background left blank gaps below the fold. It's now `position: fixed`, so it always fully covers the browser window regardless of scrolling.

**Earlier fix:**
- **Fixed a race condition where reaching the target didn't stop the game.** If you clicked a speed button (1×/5×/10×/20×) in the brief moment right after a monkey matched the target, the game would silently breed an entirely new generation before the win screen appeared — looking exactly like "it hit the target but kept going." The win-detection timer wasn't being tracked anywhere, so a speed change would reschedule the wrong next step (breeding instead of the win screen). Fixed by tracking a `pendingWin` flag: once a win is detected, any speed change now correctly reschedules the win screen itself instead of accidentally advancing to the next generation.
- **Menu background no longer freezes at launch size.** The scrolling character field behind the main menu was sized once when the page loaded and never updated — resizing the browser window left mismatched gaps. It now regenerates correctly on resize.

**This version:**
- **Family tree is now an actual branching tree**, not a flat vertical list — built with the classic nested-connector CSS pattern, root at top, branches growing downward, horizontally scrollable for wide trees.
- **Every monkey gets its own unique name.** Previously children inherited their fitter parent's name, so an entire lineage could show the same name over and over (e.g. every ancestor called "Dash"). Names are now assigned fresh at birth from an 80-name pool and never inherited.
- **Breeding simplified to top-2 elitism.** Instead of tournament selection across the whole population, every generation's children are now bred exclusively from that generation's #1 and #2 monkeys. This is both simpler to reason about and is what makes the family tree a genuine two-parent binary tree instead of an approximation.
- Long champion reigns collapse into a single tree node with a generation range (`GEN 12–61`) instead of one node per generation.

**Earlier fixes carried forward:**
- Mid-generation speed changes now rescale the remaining time correctly for every phase (typing, scoring, breeding), not just typing.
- Mobile column layout and the CSS breakpoint now agree (both 640px).
- The monkey grid re-flows correctly on resize/rotation instead of keeping stale columns.
- General timer-cleanup robustness so quitting mid-phase never leaves an orphaned timeout running.

---

## Files

```
evotype/
├── index.html   HTML structure and screens (menu, setup, game, win)
├── style.css    All visual rules — responsive, mobile-first
├── game.js      Genetic algorithm, animation loop, all game logic
└── README.md    This file
```

---

## Charset

Monkeys type from this character set only (uppercase, so genomes can always match the uppercased target):

```
ABCDEFGHIJKLMNOPQRSTUVWXYZ
0123456789
SPACE . , ! ? '
```

Anything typed in the setup box is automatically uppercased and stripped of unsupported characters.

---

## Tips

- **Short phrases** (5–10 chars) converge in a handful of generations even at 1×. Good for watching the algorithm up close.
- **Long phrases** (30–40 chars) can take hundreds of generations. Crank the speed to 10× or 20× and watch the fitness graph climb.
- **Small populations** (4–8) are dramatic — you can read every monkey's name and genome. One lucky mutation can completely change the leaderboard.
- **Large populations** (40–60) converge faster but the grid gets busy. The heatmap in the stats panel shows the spread at a glance.
- The **leader streak** counter in stats shows how many consecutive generations the current best monkey has held the #1 spot. Long streaks mean the population is converging — diversity is low.
- When the mutation rate (shown in stats) drops below 2%, you're in the final stretch.

---

## Background

The **Infinite Monkey Theorem** states that a monkey hitting keys randomly on a typewriter for an infinite amount of time will almost surely type any given text, including the complete works of Shakespeare. The probability is non-zero, so given enough time (and enough monkeys) it must eventually happen.

EvoType shows why **evolution** is so much faster than pure randomness: instead of each generation starting from scratch, good partial solutions accumulate and combine. A 20-character phrase that would take a single monkey ~62^20 ≈ 7 × 10^35 random attempts can be found by a population of 20 in a few hundred generations — roughly 20 × 300 = 6,000 attempts.

The key insight is **inheritance with selection**: children resemble their parents, and better parents have more children.
