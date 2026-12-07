# UI Design Direction

- **Aesthetic**: Neutral dark precision desktop style (macOS Dark Mode + Vercel Geist + Linear restraint).
- **Color Temperature**: Strictly neutral, zero-saturation charcoal grays (`#0b0d10` canvas, `#121314` chrome, `#181a1d`–`#1b1c1d` elevated surfaces). Never use blue-tinted slate/navy grays.
- **Hierarchy**: Separate panels and rows with subtle luminance steps and crisp `1px` neutral borders (`rgba(255,255,255,0.08)`–`0.12`). Avoid heavy drop shadows, neon glows, and decorative gradients.
- **Color Discipline**: Monochrome by default. Use high-contrast white (`#ffffff` bg / dark text) for primary CTAs, muted neutral gray for secondary actions, and reserve accent color (`#2f6feb` / semantic status dots) strictly for active toggles, links, and agent states.
- **Layout & Density**: Clean, keyboard-first, generous breathing room around content without wrapping every section in nested rounded cards. Choose layout structures freely based on the task.
