# Techniques: names, fit and build

A vocabulary, not a menu. Start from what the page needs to say, find that group, and take the row that acts out the concept. Most sites need one signature and none to two supports (`SKILL.md`, section 2).

The Spanish name is what the maintainer may call it. **Weight** is the build and runtime cost: low (CSS), mid (some JS), high (3D, media sequences, shaders).

## "It is the same thing, now in another state": continuity

| Technique | What is seen | Fits | Does not fit | Build | Weight |
|---|---|---|---|---|---|
| **Crossfade** (fundido cruzado) | One view fades out while the next fades in | Two states of one place: day/night, before/after, a variant | When the visitor must see what moved where | View Transitions default, or opacity; about 2px of blur mid-way hides the double image | low |
| **Shared element transition**, morph (elemento compartido) | A thumbnail travels and grows into the detail view | List to detail, card to page, button to dialog | Unrelated items; very different proportions | Same `view-transition-name` on both sides, unique per page; Motion `layoutId`; GSAP Flip | low-mid |
| **FLIP layout animation** (reordenamiento animado) | Items glide to their new places | Filter, sort, expand, drag | Very long or constantly updating lists | View Transitions, GSAP Flip, Motion `layout` | mid |
| **Page transition**: wipe, curtain (barrido, telón) | A surface covers and uncovers the change of page | A change of chapter in a brand site | Frequent navigation, forms, tools | Cross-document View Transitions with a `clip-path` | low-mid |
| **Shape morph** (morfismo de forma) | One outline becomes another | An icon that changes meaning; an idea turning into the next | Complex unrelated shapes | GSAP MorphSVG; `clip-path` with matching points | mid |

## "Look here": focus

| Technique | What is seen | Fits | Does not fit | Build | Weight |
|---|---|---|---|---|---|
| **Blur reveal** (aparición desde el desenfoque) | Content sharpens as it arrives | One soft, quiet entrance | Paragraphs, many items, the hero headline | `filter: blur()` plus opacity on a small area | low |
| **Focus pull** (cambio de foco) | Sharpness passes from one layer to another | Directing the eye between two subjects of a scene | When both must be read | Cross-animate blur on two layers, or swap pre-blurred images | mid |
| **Progressive blur** (desenfoque progresivo) | Blur grows towards an edge | Keeping a bar readable over moving content | As decoration over text | 3 to 6 stacked masked `backdrop-filter` layers | mid |
| **Dock magnification** (magnificación tipo dock) | Items swell near the pointer and neighbours make room | A small set of objects worth playing with: tools, records, stamps | Text navigation, dense menus, touch | Pointer distance to scale through a spring; still on touch and keyboard, with a clear focus state | mid |
| **Magnifier lens** (lupa) | A round window shows fine detail | Fabric, maps, artwork, print, pixel art | A source without the resolution | Scaled background in a circle; tap or button route to zoom | low |
| **Spotlight mask** (foco, linterna) | Only the area near the pointer is revealed | Night, archaeology, x-ray, something hidden | Content people need to read | Radial `mask` moved by two CSS variables | low |

## "This is how it is made": explanation

| Technique | What is seen | Fits | Does not fit | Build | Weight |
|---|---|---|---|---|---|
| **Exploded view** (vista de despiece) | The object separates into parts along an axis, and goes back together | A thing with real layers: a device, a book, a dish, a garment, a software stack | Parts that mean nothing; inventing parts that are not there | See the recipe below | mid-high |
| **Scroll scrubbing** (animación ligada al scroll, tipo Apple) | An object turns or assembles frame by frame with the scroll | One physical product, once per page | Several per page; phones on mobile data | Canvas with preloaded frames; fewer and smaller on phones; a poster as fallback | high |
| **Camera move**: dolly, orbit, fly-through (movimiento de cámara) | The viewpoint approaches or circles the subject | Showing scale, place, or the way inside | A backdrop behind text | Three.js; a camera on a path driven by one progress value | high |
| **Line drawing** (trazo que se dibuja) | A stroke draws itself | Routes, blueprints, signatures, circuits, anatomy | Filled, detailed artwork | `stroke-dashoffset` with `pathLength="1"` | low |
| **Cutaway, x-ray** (corte, rayos X) | A moving edge shows the inside or the earlier state | Before/after, structure, restoration | Two images that do not line up | `clip-path: inset()` bound to a drag handle or a range input | low |

## "Follow me": story

| Technique | What is seen | Fits | Does not fit | Build | Weight |
|---|---|---|---|---|---|
| **Scrollytelling** (relato con scroll) | The stage changes as the text advances | An argument or process whose order matters | Lookup, pricing, docs | A `sticky` stage and steps in normal flow, with IntersectionObserver or a scroll timeline | mid |
| **Pinned scene** (escena fijada) | The page holds still while something completes | The signature moment | More than one or two per page; long text inside | `position: sticky` in a tall section; about 1 to 2 screens per beat | mid |
| **Horizontal section** (tramo horizontal) | Vertical scroll moves the scene sideways | A timeline, a street, a train, a film strip | Long content, forms | A native sideways scroller with `scroll-snap` first; `sticky` plus `translateX` if the concept needs it | mid |
| **Stacking cards** (tarjetas que se apilan) | Each card covers the one before | 3 to 5 equal ideas; a deck, files, layers | Cards taller than the screen | `position: sticky` with stepped `top` | low |
| **Scroll-lit text** (texto que se enciende) | Words light up at reading pace | One short manifesto | Text needed quickly | `animation-timeline: view()`; unlit words still pass contrast | low |
| **Opening scene** (escena de apertura, preloader) | A brief sequence hands over to the hero | A real wait for heavy assets | Hiding a wait that need not exist; repeat visits | The loading object becomes part of the hero; skippable, once per session | mid |

## "Come and explore": collections

| Technique | What is seen | Fits | Does not fit | Build | Weight |
|---|---|---|---|---|---|
| **3D curved gallery**, cylinder (galería curva 3D) | Panels wrap around a curve and turn with a drag | 8 to 20 strong images to wander through: memories, work, records | Comparing, searching, reading | See the recipe below | mid-high |
| **Infinite canvas** (lienzo infinito) | A field of items to pan in any direction | An archive where getting lost is the point | A goal to reach; a footer people need | Drag with wrapped positions; offer an index view | high |
| **Bento** | Tiles of different sizes in a tight grid | Features of truly unequal weight | A default for any feature list: it is now a cliché | CSS Grid with spans; DOM order equals reading order | low |
| **Marquee** (marquesina) | An endless strip | Ambient signage: a ticker, a station board, a fairground | Information or links people need | A duplicated `aria-hidden` set plus `translateX`; pause control | low |

## "This is our voice": type

| Technique | What is seen | Fits | Does not fit | Build | Weight |
|---|---|---|---|---|---|
| **Kinetic typography** (tipografía cinética) | Lines, words or letters move the way the words mean | One headline that carries the voice | Body text; every heading; the same rise on every line | GSAP SplitText with accessible text; split after fonts load | mid |
| **Variable font play** (ejes variables) | Weight, width or slant changes with pointer, scroll or state | A type-led identity; pressure, breath, volume | Running text; a family without axes | `font-variation-settings`; width reflows, so fix the box | low-mid |
| **Text scramble** (texto que se descifra) | Glyphs resolve into words | Ciphers, departures boards, signals | Any tech product by default | GSAP ScrambleText; real text exposed, animated copy hidden from readers | low |
| **Mask reveal** (revelado con máscara) | A shape or edge uncovers type or image | Editorial entrances; a shape taken from the logo or the subject | The hero image at first load | `clip-path` or `mask` | low |

## "You can almost touch it": depth, matter, response

| Technique | What is seen | Fits | Does not fit | Build | Weight |
|---|---|---|---|---|---|
| **Layered parallax** (paralaje) | Far layers move slower than near ones | A scene with real planes: landscape, stage, diorama | Text blocks; every section | `animation-timeline` on `transform`; small differences, about 0.7 to 1.3 of the scroll speed | low |
| **Pointer parallax** (paralaje con el puntero) | Layers shift a little with the pointer | One composed hero | Touch; behind text | Two CSS variables and a factor per layer | low |
| **Displacement hover** (distorsión de imagen) | The image ripples or melts into another | Water, heat, glass, music, fashion | Products that must be seen exactly | A shader (OGL or Three.js) on one shared canvas | high |
| **Grain, dithering, halftone** (grano, tramado) | Film noise or patterned tone | Print, analog, early computing | A layer added out of habit; small text | A static tile; freeze it | low |
| **Magnetic element** (elemento magnético) | A control leans towards the pointer | One main action in a playful brand | Every button; tools | Pointer offset through a spring; the hit area stays still | low |
| **Custom cursor** (cursor propio) | The pointer becomes a tool of the concept | When it tells what can be done: drag, cut, light | A dot that trails for no reason | `cursor: url()` first; `pointer: fine` only | low |
| **Spring physics** (física de muelle) | Motion with inertia that settles | Drag, throw, release, anything handled | Routine UI that should not bounce | Motion or GSAP; `linear()` for fixed springs | low-mid |
| **Sound** (sonido) | Ticks, ambience, an instrument | The subject sounds: music, a place, a machine | Default on; tools | Web Audio after a click, with mute | mid |

## Qualities of any motion

- **Stagger** (escalonado): siblings start one after another. Use it when the order means something, and keep the total short.
- **Overlap and follow-through** (solapamiento, arrastre): the next move starts before the last ends, and light parts settle after heavy ones. This is what makes motion feel physical instead of sequenced.
- **Lead and support**: the lead moves first and furthest; support starts slightly later and travels less.
- **Easing**: arrivals decelerate; exits are shorter; `linear` only for motion tied to scroll or for endless loops.
- **Smooth scrolling** (scroll suavizado, Lenis): only when WebGL must stay in step with the scroll. Never by default.

## Recipe: exploded view

1. **List the real parts** and what each one tells. Four to eight. If they have no story, choose another technique.
2. **One progress value from 0 to 1** drives everything, so it runs backwards as well as forwards. Each part has an offset on one shared axis (vertical or isometric) and position = offset x progress.
3. Choose the route by the assets available:
   - **Layers**: transparent images or DOM panels inside a `preserve-3d` parent. Lightest, crisp text, one angle.
   - **Model**: glTF with named parts, offset in Three.js. Any angle; needs a good model.
   - **Rendered sequence**: scrubbed frames. Best light and material; heaviest and not interactive.
4. Outer parts leave first and the core last. Overlap the moves; do not release everything at once.
5. Labels are HTML, appear once their part has settled, and use a leader line that follows the part.
6. Hold the open state long enough to read, then close it: the reassembly is half of the pleasure.
7. Phone: vertical axis, fewer parts, one label at a time. Reduced motion: the open diagram, still and labelled.

## Recipe: 3D curved gallery

1. For `n` panels of width `w`, the radius is `(w / 2) / tan(π / n)`, plus some air. The visitor stands outside (convex: a carousel) or inside (concave: a panorama, more enveloping).
2. **CSS 3D** is enough up to about 20 panels: `rotateY(i * 360deg / n) translateZ(radius)` in a `preserve-3d` parent; for concave, a negative radius. Three.js only for bent panels, shaders or many images.
3. Drag with inertia that settles on a panel. The centred one faces the visitor, sharp and full size; the rest lose light or focus with the angle.
4. Opening a panel is a shared element transition, and closing it returns to the same place.
5. Underneath there is a real list: arrow keys turn it, focus brings a panel to the centre, and each image has its text.
6. Phone: a swipe with a flatter curve, one panel and the edges of its neighbours. Reduced motion: a flat `scroll-snap` row.

## Starting numbers

Tune by eye; these are starting points, not limits. Seen once: 600 to 1200 ms per move. State changes: 200 to 350 ms. Press and hover: 100 to 200 ms. Stagger: 30 to 80 ms in UI, 80 to 150 ms in a headline. Entrances: `cubic-bezier(0.16, 1, 0.3, 1)`; scenes: `cubic-bezier(0.65, 0, 0.35, 1)`.

## Platform (checked 2026-12; check again before relying on it)

- **In the current Chrome, Safari and Firefox:** View Transitions in one document and across documents, scroll-driven animations (`scroll()`, `view()`), `@starting-style`, `linear()`. Across documents and scroll-driven only reached Firefox in late 2026, so use `@supports` and leave a finished page without them.
- **Chromium only:** scroll-triggered animations (`animation-trigger`) and element-scoped View Transitions. Use IntersectionObserver instead.
- **Order of choice:** CSS, then the library the project already has, then GSAP (timelines, pinning, text, SVG; free with all its plugins, but not MIT: it forbids use in visual animation builders that compete with Webflow) or Motion (React, springs, gestures; MIT). OGL for a single shader, Three.js for a scene. Rive for interactive illustration.
- One motion library per project. Avoid Theatre.js: its public development is paused.

## Where they break

- **Phone browser bars:** size pinned scenes in `svh`; `vh` hides the bottom and `dvh` jumps during the scroll.
- **Sticky does nothing:** an ancestor has `overflow: hidden`; use `overflow: clip`.
- **Split text:** screen readers may spell it out and links inside are lost; keep a readable copy, and split again after a resize.
- **Image sequences:** every decoded frame takes about width x height x 4 bytes of memory. Fewer frames, smaller frames, release them after.
- **Several WebGL canvases:** browsers drop the oldest ones. Use a single canvas.
- **Animating `width`, `height` or `top`:** it shifts the layout. Animate `transform` or `clip-path`.
- **A global reduced-motion reset that sets every duration to 0:** it removes motion instead of making it gentler. Write the alternative per effect.
