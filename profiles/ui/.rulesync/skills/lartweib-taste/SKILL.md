---
name: lartweib-taste
description: "The maintainer's UI bar: concept, signature interaction, motion, precision. Overrides other design skills' house rules. Load with impeccable to design, restyle or review a UI."
metadata:
  author: Federico Ara
---

# lartweib-taste

This skill holds what the maintainer expects from a UI, not a style. It sets no palette, font or theme: each product's concept decides those. For method, use the other design skills:

| Need | Skill |
|---|---|
| Process: shape, craft, audit, polish | `impeccable` |
| Compliance review | `web-design-guidelines` |
| Mobile adaptation | `impeccable` (`adapt`) |
| Names, fit and build notes for effects | [references/techniques.md](references/techniques.md) |

## Precedence

Highest wins:

1. The project's `DESIGN.md`, tokens, or the maintainer's own mockups. Build mockups faithfully, list every deviation and give a reason for it.
2. This skill.
3. The house rules of the other design skills. Their fixed bans and reject lists (fonts, monospace, eyebrows, gradients, glows, cream grounds, scroll effects) never veto a choice the product's concept calls for. Say in the report which rules you waived.

The concept comes from section 2, also when another skill deals or assigns a direction (`impeccable` does for a new site): treat that one as one more candidate and give it the same swap test.

## 1. The bar

- The target reaction is "you can tell it was made with love and care": premium and crafted, at award-site level. "Made by AI in 2 minutes" is a failure even when the page works.
- Rejection words to recognise: genérico, hecho con IA, de manual, simplón, prototipo, soso, "parece un Jira". When you hear one, the direction failed, not a detail. Re-propose; don't patch.
- Never reuse a previous project's look. Fonts, palette and theme are chosen per product.

## 2. Concept before pixels

Avoiding a list of clichés only moves the page to the next cliché. What makes a site its own is one idea that the visuals and the interaction act out. For a new surface or a new direction, settle these in order, in a few lines, before any layout:

1. **The rut.** Describe the page this category always ships, and its obvious opposite. Both are taken.
2. **The concept.** One sentence built from this product's own world: its material, tools, place, history, or how it works. Swap test: if the sentence still fits a competitor after changing the name, start again.
3. **The signature.** The one interaction a visitor would describe to someone else, and why it acts out the concept. Look first for something the visitor does to the subject (turn it, open it, draw, drag, play it), then for something they watch.
4. **The support.** None to two more techniques, each with its reason. None is a valid answer.
5. **The assets.** What must be made or captured for this product (3D, illustration, photos, type, real screenshots). If the concept needs an asset you cannot produce well, say so and change the concept; never fake it with a crude stand-in.

Pick techniques by what they say, from [references/techniques.md](references/techniques.md), and call them by the names there, so "exploded view" or "shared element transition" means the same thing to everyone. An effect that would fit any site equally well does not belong on this one.

**The concept reaches the whole page.** The usual failure is to spend it on the hero and fill the rest from habit. Cover the hero: if the remaining sections would fit another business, they are not finished. Decide for each section what form its content takes in this product's world, before falling back on the habits in section 7.

A change inside an existing design follows that design's concept; skip these steps.

## 3. Two kinds of surface

Judge each surface, not the whole project: a shop has a brand home and a working checkout.

| | Brand: landing, launch, portfolio, story | Use: app, dashboard, form, docs, checkout |
|---|---|---|
| Job | Be remembered | Get out of the way, with character |
| Signature | A scene or a toy | The product's core action, made satisfying |
| Pace | Slow enough to appreciate | Quick; feedback feels immediate |
| Scroll | May tell a story | Only scrolls |
| Never | Block the way to price, contact or purchase | Entrance choreography on every visit |

## 4. Identity

- Every product gets its own world, and every component belongs to it: buttons, toggles, icons, tooltips, the scrollbar, empty states and the 404 page. A generic control on a themed page is a bug.
- Type has character on brand surfaces. A plain font that conveys nothing is rejected there. Body text stays readable.
- Color has meaning (yours, active, primary, a change of state or chapter), never decoration.
- The palette comes from the concept, not from the mood of the category. Write down the one anyone would guess (night: blue-black, teal and one amber accent; craft: cream, serif and terracotta) and leave it. Take colors from the product's real things: a material, a tool, a printed paper, a uniform, a place at a given hour. The options you offer do not share a palette.
- Surfaces are not flat and empty by default: give them a material that fits the concept.
- The product's own assets come first (real screenshots, game sprites at integer scale). The rest stays crisp, logos included.

## 5. Motion

Motion is where the maintainer most wants detail and where agents most often fall short.

- **Pace follows frequency.** What is seen once can take its time: smooth, delicate, slightly slow; if in doubt, slow it down a little. What is used all day is quick and subtle. Actions started from the keyboard do not wait for motion.
- **Give each moving thing a role**: one lead, a few that support it, the rest still. When everything moves, nothing is seen.
- Reveals feel drawn: items appear in sequence and leave in reverse, faster than they came; nothing teleports between states. The same fade-up on every section is not a reveal, it is a reflex.
- Interaction feedback is rewarding to look at (hover, complete, discard, view changes).
- Effects stay clean and subtle: the signature and its support, never one flourish after another. Removal test: take the effect away; if nobody would miss it, leave it out.
- Banned: abrupt expansions, motion that is too fast or janky, blinking cursors and blinking UI, hurried effects next to a delicate page.
- `prefers-reduced-motion` makes motion gentler, not absent: swap travel, zoom and parallax for a short fade or a still composition that says the same thing.

### Floor for any strong effect

Award sites score worst on usability and accessibility. Take their craft, not that.

- The page reads complete without the effect: content is visible if a script fails, and hidden states are added only once the script runs.
- The hero headline and main image paint in the first frame; never fade them in from invisible.
- Scroll stays the visitor's: native speed and direction, no stepping through sections, no long pinned stretch without progress.
- Text and controls stay in the DOM, reachable by keyboard, with visible focus and readable contrast at every point of the animation.
- Sound only after the visitor asks for it, with a mute control.
- Phones get a version designed on purpose (fewer layers, a poster, a swipe), not the desktop effect at 20 fps.
- Loops and 3D pause off screen. If it drops below about 50 fps on a mid-range device, simplify it.

## 6. Precision (the most frequent correction)

- Symmetry and alignment: sibling cards share structure, titles line up, columns align, centred things are centred.
- Spacing is consistent between sections; gaps that are too large or too cramped both get flagged.
- Text never overflows a card, pill or cell. Long content is handled on purpose (truncate plus a themed tooltip).
- Content keeps a coherent max-width on every page; nothing runs full-width on 4K.
- In app shells, panes absorb extra width: no dead gutter when a sidebar collapses.
- Type sizes do not jump while reading on mobile.
- Try the layout with the worst real data: the longest name, an empty list, a huge number.

### On phones

- Full-height layouts use `dvh` or `svh`, never bare `100vh`; fixed and sticky elements pad with `env(safe-area-inset-*)`, which needs `viewport-fit=cover` in the viewport meta.
- Primary actions sit within thumb reach (bottom third); taps are 44px or larger.
- Nothing is hover-only; form fields are 16px or larger, so iOS does not zoom.
- Desktop patterns get a mobile form, not a shrunk copy: a table becomes cards, a modal a bottom sheet, a wide sidebar a bottom nav or a drawer. Each keeps the product's identity.
- No horizontal scroll at 320px.

## 7. Hard bans

- Emoji as icons or in UI copy.
- A generic AI-dashboard look, or a Jira-style table as the main view of a tool.
- Decorative leftovers that read as artefacts, such as gradient fades over text boxes.
- Controls foreign to the project's system.
- Copy that over-promises or misleads; invented figures, customers or testimonials.

### Habits that give it away

Leave these out by default. Each can stay only when the concept asks for it, and the report says why:

- A small label or italic line above a heading.
- Copy in short balanced pairs ("Three walks, three tides"), strings of clipped sentences, "not X, but Y", and a closing aphorism. Write the way someone from this business would explain it to a customer: concrete, with sentences of different lengths.
- Three equal cards or columns, a row of big figures, a row of outline icons with labels.
- A dark ground with a single warm accent.
- One word of the headline in italics or in another color.

## 8. Process

1. Before building a new surface, offer 3 to 5 clearly different options, or one premium candidate plus radical alternatives. Each has its own concept and signature: the same page in another palette is not another option. Keep each option modular: the maintainer often combines parts of several.
2. Then build without asking at every step; the maintainer expects judgment, not hand-holding. Build the signature first: if it does not work, the concept has to change while that is still cheap.
3. Verify in a real browser at 320px, mobile, tablet, desktop and 4K widths, and look at the screenshots before claiming done: alignment, overflow, spacing and max-width.
4. Verify motion as motion. A still cannot show timing: capture a run of frames across each transition, scroll the scene forwards and backwards, interrupt it halfway, and check reduced motion and a phone width.
5. Take principles from at most three reference sites or brands, never their identity.
