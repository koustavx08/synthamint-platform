---
name: SynthaMint
description: A dark illustrated workspace for making art and comics.
colors:
  night: "#061431"
  paper: "#fff8e8"
  sun: "#ffda9d"
  coral: "#ff865b"
  mist: "#c3cee4"
  rule: "#435673"
  field: "#0e2145"
  action-ink: "#131833"
  action-glass: "#0715349e"
  wallet-fill: "#06143199"
  session: "#102448"
  session-heading: "#193560"
typography:
  display:
    fontFamily: "'Source Serif 4 Variable', Georgia, serif"
    fontSize: "clamp(4rem, 6.85vw, 6rem)"
    fontWeight: 430
    lineHeight: 0.99
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "'Source Serif 4 Variable', Georgia, serif"
    fontSize: "clamp(2.65rem, 5.5vw, 5.6rem)"
    fontWeight: 430
    lineHeight: 1.04
    letterSpacing: "-0.04em"
  section:
    fontFamily: "'Source Serif 4 Variable', Georgia, serif"
    fontSize: "clamp(1.7rem, 2.4vw, 2.45rem)"
    fontWeight: 430
    lineHeight: 1.04
    letterSpacing: "-0.035em"
  title:
    fontFamily: "'Source Serif 4 Variable', Georgia, serif"
    fontSize: "clamp(1.55rem, 2.5vw, 2.25rem)"
    fontWeight: 430
    lineHeight: 1.04
    letterSpacing: "-0.04em"
  body:
    fontFamily: "'Figtree Variable', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  field:
    fontFamily: "'Figtree Variable', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Figtree Variable', sans-serif"
    fontSize: "1.06rem"
    fontWeight: 720
    lineHeight: 1.55
  navigation:
    fontFamily: "'Figtree Variable', sans-serif"
    fontSize: "1.04rem"
    fontWeight: 590
    lineHeight: 1.55
  text-action:
    fontFamily: "'Figtree Variable', sans-serif"
    fontSize: "1rem"
    fontWeight: 650
    lineHeight: 1.55
rounded:
  caption: "7px"
  field: "12px"
  panel: "14px"
  artwork: "15px"
  wallet: "32px"
  action: "50px"
spacing:
  compact: "8px"
  control: "10px"
  field: "14px"
  inline: "16px"
  panel: "22px"
  row: "32px"
  workbench: "36px"
  gallery: "44px"
components:
  button-primary:
    backgroundColor: "{colors.coral}"
    textColor: "{colors.action-ink}"
    rounded: "{rounded.action}"
    typography: "{typography.label}"
    padding: "12px 27px"
  button-primary-hover:
    backgroundColor: "{colors.sun}"
    textColor: "{colors.night}"
  button-secondary:
    backgroundColor: "{colors.action-glass}"
    textColor: "{colors.paper}"
    rounded: "{rounded.action}"
    typography: "{typography.label}"
    padding: "12px 27px"
  button-secondary-hover:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.night}"
  button-text:
    textColor: "{colors.sun}"
    typography: "{typography.text-action}"
    padding: "10px 0"
  button-wallet:
    backgroundColor: "{colors.wallet-fill}"
    textColor: "{colors.paper}"
    typography: "{typography.text-action}"
    rounded: "{rounded.wallet}"
    padding: "0 20px"
  prompt-field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.paper}"
    typography: "{typography.field}"
    rounded: "{rounded.field}"
    padding: "14px 17px"
    width: "100%"
  navigation:
    textColor: "{colors.paper}"
    typography: "{typography.navigation}"
  prompt-row:
    textColor: "{colors.mist}"
    padding: "32px 0"
  session-panel:
    backgroundColor: "{colors.session}"
    rounded: "{rounded.panel}"
  session-heading:
    backgroundColor: "{colors.session-heading}"
    padding: "22px"
  mint-review:
    padding: "28px 0 0"
---

# SynthaMint design system

## Overview

**Creative North Star — “Animated skies”**

SynthaMint feels like a sketchbook opened at dusk. Warm lettering sits in the dark part of a painted sky. Apricot light catches one word of a title, the arrows beside prompts and the edge of a focused field.

In the studio, the same deep blue surrounds the creator’s drawing. The page gives the prompt room to breathe beside the preview. Fine rules divide ideas, while a solid coral button draws the eye to the next step.

**Key Characteristics**

- A continuous ink background behind both illustration and text.
- Light serif titles paired with sturdy sans serif controls.
- Open rows for browsing and a split workspace for creating.

## Colors

Sunset colors pick up the light in the painting and guide the eye through the controls.

### Primary

**Sunset coral** marks the main action and selected form controls. **Action ink** keeps labels dark on coral.

### Secondary

**Apricot sun** highlights italic type, link arrows, the active route and keyboard focus. Selected text uses the same color behind midnight ink.

### Neutral

**Midnight ink** covers the page. Use **warm paper** for titles and entered text, **blue mist** for supporting copy and a **slate rule** between rows. Fields and session panels use successively lighter blues. Translucent navy keeps the painting visible through outlined controls.

**The Coral Rule.** Use the solid coral fill for the main action in a group. Give the other choice a pale outline.

## Typography

Source Serif 4 gives the titles their fine strokes and open curves. Figtree carries prompts, navigation and controls, with tabular figures for changing counts.

- **Display** uses close leading over artwork. It scales to the available width and switches to a centered setting in portrait.
- **Headline and section** share the same upright weight. Shorten the measure of the supporting paragraph to 64ch in the studio.
- **Title** gives each idea a distinct name. Keep its description within 62ch.
- **Body and label** share a sans serif family. Increase weight for actions and use sentence case for their labels.

**The Italic Rule.** Keep the title upright and use apricot italics for a short phrase that deserves emphasis.

## Layout

Use generous outer margins for the artwork and masthead, with a shared gutter of at least 6.3vw on wide screens. Center the studio and reading areas within 87.4% of the viewport, up to 1240px wide.

The studio divides the space between the form and preview in a 1.15 to 1 ratio with a fluid gap (36–100px). The gallery fits as many columns as space allows, with a preferred minimum width of 430px and a 44px gap.

At 1000px and below, tighten the masthead and button padding. At 900px, collapse the routes into a menu. At 760px or on a square or portrait screen, place the artwork beneath the introduction and stack the studio columns. At 520px and 380px, condense wallet and action labels while keeping their accessible names.

## Elevation & Depth

The painting supplies depth through light and overlapping forms. The studio uses changes in blue and thin dividers. The mobile menu floats above content on a diffuse shadow. Keep the session panel flat.

**The Horizon Rule.** Preserve the artwork’s proportions as it fills the panorama. Soften its edges with a gradient mask and keep the focal subject clear of the fade.

Center the wide sky vertically and fade its top and bottom edges. In the stacked layout, anchor the painting to the bottom, keep the crop near the right edge (97% horizontally) and soften the top edge where it meets the introduction.

The panorama opens once, easing from a slightly darker, closer view to its resting position over 1.6 seconds. Honor reduced motion for both the illustration and control transitions.

## Shapes

Round action ends fully. Keep smaller curves on editable fields, contained panels and framed artwork. A compact dark caption sits inside a preview’s lower left corner. Prompt rows span the page between straight, single-pixel rules.

## Components

### Actions

Pair a short verb with a small directional arrow. Primary and secondary actions have a minimum height of 55px on desktop and 49px in the stacked layout. The primary fill changes to apricot on hover and the secondary fill to paper. Text actions gain an underline. Disabled buttons dim to 62% opacity.

### Prompt field and preview

Place a visible label above the field. Use a light blue border and an apricot caret. Focus adds a 2px outline with a 1px offset. Allow vertical resizing. Fit the complete illustration within 70svh in the studio preview.

### Mint review

Separate the optional mint step from the preview with a thin slate rule, leaving 22px above the rule and 28px of padding below it. Give headings and paragraphs 16px of vertical margin and inputs 12px. Place the public upload notice immediately above the mint action so creators see what becomes public before the wallet opens.

### Navigation

Pair the apricot sun and coral wave mark with the SynthaMint wordmark opposite the routes and outlined wallet control. Underline active and hovered links in apricot. Keep the wallet visible beside the mobile menu toggle. Escape closes the menu and returns focus to the toggle.

### Prompt rows

Make the entire row a link. Give the title 30% of the desktop grid and let the description fill the space before the arrow. On hover, turn the title apricot. On narrow screens the description spans both columns below the title and arrow.

### Collaboration panels

Use a lighter heading band over the deeper session background. Keep the controls grouped in the body, with rounded outer corners clipping the band.

## Do's and Don'ts

### Do

- Do place cream text against the darkest part of the illustration.
- Do show examples with a visible caption and keep the original prompt near the result.
- Do keep the arrow beside its prompt title when the description moves below.

### Don't

- Don't crop a creator’s preview to fill a fixed frame.
- Don't give the wallet control the same visual weight as the main creation action.
- Don't rely on color alone to identify the current navigation link.

## Motion

One authored moment: the hero sky drifts slowly and pauses off screen. Elsewhere motion only answers input or shows progress. Spatial motion is disabled under reduced motion; the loading fade stays.
