---
name: SynthaMint
description: A one-bit desktop where the only colour is the artwork.
colors:
  ink: "#000000"
  paper: "#ffffff"
  disabled-ink: "#555555"
  placeholder-ink: "#4d4d4d"
typography:
  display:
    fontFamily: "'Silkscreen', 'Courier New', monospace"
    fontSize: "clamp(2rem, 4.6vw, 3.6rem)"
    fontWeight: 400
    lineHeight: 1.08
  headline:
    fontFamily: "'Silkscreen', 'Courier New', monospace"
    fontSize: "1.5rem"
    fontWeight: 400
    lineHeight: 1.25
  title:
    fontFamily: "'Silkscreen', 'Courier New', monospace"
    fontSize: "1.05rem"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: "Geneva, Verdana, 'DejaVu Sans', sans-serif"
    fontSize: "0.97rem"
    fontWeight: 400
    lineHeight: 1.6
    fontFeature: "'tnum'"
  label:
    fontFamily: "'Silkscreen', 'Courier New', monospace"
    fontSize: "0.92rem"
    fontWeight: 400
  titlebar:
    fontFamily: "'Silkscreen', 'Courier New', monospace"
    fontSize: "0.85rem"
    fontWeight: 400
rounded:
  none: "0px"
  action: "10px"
spacing:
  compact: "8px"
  inline: "14px"
  panel: "18px"
  gallery: "30px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.action}"
    padding: "10px 24px"
    height: "50px"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.action}"
    padding: "10px 24px"
    height: "50px"
  button-disabled:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.disabled-ink}"
    rounded: "{rounded.action}"
  button-text:
    textColor: "{colors.ink}"
    padding: "8px"
    height: "44px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "12px 14px"
    height: "50px"
  window:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  nav-link:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    padding: "8px 14px"
  nav-link-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
---

# Design System: SynthaMint

## Overview

**Creative North Star: "The One-Bit Desktop"**

SynthaMint looks like a tiny old computer. A stippled desktop holds a white menu bar and framed windows with striped title bars. Black and white draw every piece of the interface, so the only colour on screen is artwork.

Controls are blunt and physical. A hovered or current item swaps ink for paper, a pressed button drops into its own shadow and inverts, and work in progress is ringed with marching ants. The system is light only.

**Key Characteristics:**

- Black and white chrome around full-colour artwork.
- Framed windows with striped title bars and hard shadows.
- Pixel display type over a plain system sans for reading.
- State shown by inversion, line style and stepped movement.

### Motion

Motion is stepped, like frames on a slow machine. Nothing eases.

- **Window opening:** home and studio windows expand from a small central rectangle in four frames (0.32s). The second home window follows 0.16s later.
- **Picture arriving:** a new preview image opens the same way in six frames (0.6s).
- **Marching ants:** a dashed frame walks around whatever is being drawn or loaded (0.6s loop, four steps). It runs only while work is pending.
- **Press:** the button moves 4px into its shadow at once.

With reduced motion, windows and pictures appear in place and the dashed frame stands still.

## Colors

A strict two-ink palette. Grey appears only as text that is not yet active.

### Primary
- **Ink** (ink): text, borders, shadows, primary buttons, selection and focus.

### Neutral
- **Paper** (paper): windows, menu bar, fields and reversed text.
- **Disabled grey** (disabled-ink): the label of a disabled button.
- **Placeholder grey** (placeholder-ink): placeholder text in fields.

Two patterns are built from the inks. **Stipple** (ink dots 0.8px on a 6px grid over paper) covers the desktop, fills empty canvas and backs letterboxed artwork. **Stripes** (2px ink, 4px paper) fill title bars, with a paper patch behind the title.

### Named Rules
**The Artwork Colour Rule.** Colour belongs to pictures. Chrome, state and messages use ink and paper.

**The Inversion Rule.** Hover and current states in menus and lists swap ink and paper.

## Typography

**Display Font:** Silkscreen (with Courier New, monospace), self-hosted
**Body Font:** Geneva (with Verdana, DejaVu Sans, sans-serif)

**Character:** Pixel lettering names things; a plain sans carries sentences.

### Hierarchy
- **Display** (400, clamp(2rem, 4.6vw, 3.6rem), 1.08): page titles. A surface may scale it down to fit a narrow window.
- **Headline** (400, 1.5rem, 1.25): section headings and the labels of main fields.
- **Title** (400, 1.05rem): names of gallery entries.
- **Body** (400, 0.97rem, 1.6): copy, fields and counts, with tabular figures. Keep studio introductions within 68ch.
- **Label** (400, 0.92rem): buttons and menu links.
- **Title bar** (400, 0.85rem): window names, in lowercase.

The wordmark is Silkscreen 700 at 1.3rem.

### Named Rules
**The Pixel Names Rule.** Use Silkscreen for headings, labels and controls. Set prose and typed text in the body sans.

## Layout

A 56px menu bar with a 3px bottom rule runs across the top. Content sits in a centred column (92% wide, up to 1200px). A studio screen is one large window. Its workspace splits form and preview at 1.15 to 1, with a fluid gap (28–60px). Windows on the home desktop may overlap and sit at different heights.

Card grids fit as many columns as space allows: at least 250px each with a 30px gap in the gallery, and 280px with an 8px gap for folder shortcuts.

At 900px the menu links collapse into a framed drop-down. At 760px columns stack and overlaps are removed. At 520px the wordmark, wallet control and large titles shrink.

## Elevation & Depth

Depth is drawn, not lit. A window casts a solid, unblurred ink shadow down and to the right.

### Shadow Vocabulary
- **Window** (`box-shadow: 6px 6px 0 #000`): windows, session panels, gallery cards, the open menu and the wallet popover.
- **Button** (`box-shadow: 4px 4px 0 #000`): raised actions. Removed when pressed or disabled.

### Named Rules
**The Hard Shadow Rule.** Shadows are solid ink with zero blur.

## Shapes

Windows, panels and fields are square. Action buttons alone have softened corners (10px). The standard frame is a 3px ink border; 2px rules divide rows inside a popover.

Line style carries meaning: solid is at rest, dashed is focus or not ready, double marks an error.

### Named Rules
**The Square Window Rule.** Round only the action buttons.

## Components

### Buttons
- **Shape:** softened rectangle (10px), at least 50px tall, 3px border.
- **Primary:** ink fill, paper Silkscreen label, button shadow, optional 20px line icon.
- **Secondary:** paper fill, ink label.
- **Hover:** a 3px ink outline offset by 3px.
- **Active:** shifts 4px, loses its shadow and inverts.
- **Disabled:** dashed border, grey label, no shadow. The label stays readable.
- **Text action:** underlined, at least 44px tall; inverts on hover.

### Inputs / Fields
- **Style:** paper with a square 3px ink border, at least 50px tall. Textareas resize vertically.
- **Focus:** 3px dashed ink outline offset by 3px, the same for every focusable control.
- **Native controls:** selects, sliders and checkboxes are drawn in ink.
- **Error:** a bold message in a 3px double frame.

### Windows / Containers
- **Frame:** paper, 3px border, window shadow.
- **Title bar:** striped, about 35–38px, with a centred lowercase name.
- **Body padding:** fluid (18–34px).

### Navigation
The menu bar holds the wordmark with its mark forced to solid ink, the route links and a framed wallet button. Hovered and current links invert. On narrow screens a framed toggle opens the links as a drop-down; Escape closes it and returns focus to the toggle.

### Folder shortcuts
A 44px line folder beside a Silkscreen name and a sentence. The whole item is a link and inverts on hover and focus.

### Gallery file cards
Each entry is a small window: the token number is its title bar, then the artwork shown whole on stipple, a name, up to three lines of description and an optional disclosure.

### Pending frame
The marching-ants border on paper. It surrounds the preview, loading screens and pending notices.

## Do's and Don'ts

### Do:
- **Do** keep chrome in ink and paper so artwork supplies the colour.
- **Do** show a creator's artwork whole, on stipple when it leaves room.
- **Do** caption example art as an example.
- **Do** show state with inversion or line style.
- **Do** use stepped timing and honor reduced motion.

### Don't:
- **Don't** add accent colours, tints or gradients for shading to the interface.
- **Don't** blur shadows or round windows and fields.
- **Don't** use smooth easing or decorative looping movement.
- **Don't** set paragraphs in Silkscreen.
- **Don't** present example art as a user's result or mint.
