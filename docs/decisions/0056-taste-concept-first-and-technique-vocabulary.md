---
status: accepted
date: 2026-12-23
tags: [ui, skills, design, motion, measurement]
supersedes: []
---

# 0056 · `lartweib-taste` puts the concept first and names techniques

## Context

The author asked for a stronger web design skill: closer to award-winning sites, further from "AI slop", with clear names for design and motion techniques, used only where they fit. `lartweib-taste` ([0044](0044-v1-profile-set.md)) said how motion should feel and named no technique.

Three research reports (2026-12-23) found:

- **Award sites.** 18 winners from 2024-2026 with a detailed write-up: 18 have one governing idea, 17 one interaction that can be named in a line, 13 assets made for the project, 10 direct manipulation, 8 a scroll-driven story. In 8 of 9 Awwwards score pages usability is the lowest score.
- **Published skills.** Lists of bans have the weakest case: Anthropic notes that naming a default can move the model to the next one. No source isolates which mechanism works. None of the skills read says when to use an exploded view, a 3D curved gallery, magnification or kinetic type.
- **Techniques.** Scroll-driven animations and View Transitions now work in the current Chrome, Safari and Firefox.

**Trial, 2026-12-23.** One invented brief, two throwaway builds, same model (Sonnet, high effort) and prompt; only the skill text changed. The author compared them blind.

| | Current skill | New skill |
|---|---|---|
| Author's choice | | Preferred: "a notch above", more cared for |
| Headings and paragraphs visible when scripts fail | 7 of 30 | 25 of 27 |
| Confirmed contrast failures (axe) | 0 | 2 |
| Builder tokens | 200k | 251k |

The author still saw AI habits in the preferred one: a small label above the heading, short paired phrases, and the colors. Both builds had landed on the same night blue, teal and amber.

**Second build, 2026-12-24.** The corrected skill together with `impeccable` 4.13.20, on another invented brief, with no control. The author judged it good enough to adopt. The three habits and the obvious palette did not come back; three equal price cards did. `impeccable` dealt a direction foreign to the business and the builder dropped it for one taken from the product. It took 324k tokens. The brief, the skill text and `impeccable` all changed at once, so it does not show what `impeccable` adds.

## Decision

`lartweib-taste` keeps its role and precedence and gains:

1. **Concept before pixels:** name the page the category always ships, write the concept in one sentence, choose one signature interaction and none to two supporting techniques, and carry the concept through the whole page.
2. **`references/techniques.md`**, read on demand: techniques grouped by what they say, each with when it fits, when it does not, and how to build it.
3. **Pace by frequency:** slow for what is seen once, quick for what is used all day.
4. **A floor for strong effects**, and motion checked as motion, not in a still.
5. **Habits left out by default,** including the author's three, unless the concept asks for them.
6. **The last word on the concept,** also over a direction that `impeccable` deals.

## Considered options

- **A (chosen):** extend `lartweib-taste`, with the catalogue in a reference file.
- **B:** one large new skill. Rejected: it would overlap `impeccable` and dilute the instructions.
- **C:** adopt a published skill. Rejected: they carry a house style or fixed bans, the reason 0044 dropped `design-taste-frontend`.

## Consequences

- Good: almost no always-on cost: the catalogue loads on demand and the description (175 characters) stays inside the limit of [0046](0046-split-always-on-budget.md).
- Accepted cost: the skill body doubles, and builds cost more tokens.
- Limits: one brief and one build per variant in the comparison, without `impeccable`. The rules on palette, copy and carrying the concept through the page came after it and were seen working in one build only.
- Pending: whether `impeccable` earns its cost next to this skill.
- When a technique fits is mostly judgement; correct the catalogue from use.

## Evidence

- Research reports, 2026-12-23, and both trials (internal research, not published).
- Awwwards criteria: https://www.awwwards.com/about-evaluation/
- Anthropic, improving frontend design through skills: https://claude.com/blog/improving-frontend-design-through-skills
- Credits for adapted ideas: [ui profile README](../../profiles/ui/README.md#credits).
