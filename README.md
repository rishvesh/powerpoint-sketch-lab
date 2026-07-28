# PowerPoint Sketch Lab

A dependency-free static demonstrator for the reverse-engineered PowerPoint
Sketched Line algorithm.

Open `index.html` directly in a modern browser. No installation, build step,
server, or internet connection is required.

The page includes:

- a live square preview for all three sketch styles and every uint32 seed;
- the exact MT19937 and straight-segment geometry algorithm;
- a namespace-prefix-agnostic DrawingML parser;
- extraction of the seed, style, original geometry type, and path viewport; and
- cubic Bézier conversion from control-point form to power-basis coefficients:
  `P(t) = a·t³ + b·t² + c·t + d`.

The preview uses a square with a configurable local DrawingML size. Rotation
and flips are intentionally omitted because PowerPoint applies those after the
local sketch geometry is generated.
