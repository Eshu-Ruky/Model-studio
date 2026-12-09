# Cap Studio: design handoff (from Lori, Web & Graphic Designer)

Repo: https://github.com/Eshu-Ruky/Model-studio. Pushing to main deploys the live site (GitHub Pages), so ask Ruky before pushing to main.
Owner rules: full quality always (no image or model compression or downscaling), test before merging, keep logo credit as small footer text "Logos: SportsLogos.net".

## Done and live on main
- Part 1 styling (PR 3): design tokens applied to editor and viewer, light and dark mode, WCAG contrast >= 4.5:1, tap targets >= 44px.
- App icon, favicon, maskable icon, manifest (PR 6). Sources are in src/icons/. The viewer uses the system font stack; the editor still loads Inter from Google Fonts (src/editor.html:85), which is a known nit.

## Files in this folder
- tokens.css: the design system. Colors use light-dark(), plus Inter (UI) and Space Grotesk (display), text sizes 12/13/14/16/20/24, 4px spacing scale, radius 8/12/16/pill, --tap:44px, and .btn, .card and .input styles.
- before/ and screens/: before and after screenshots. pw/before.json and pw/after.json hold the tap-size audits.
- icon/: icon.svg (master), favicon.svg (dark variant), PNGs (16/32/180/192/512), favicon.ico, site.webmanifest, head-snippet.html, icon-maskable.svg and -512.png (cap at 76%, inside the safe circle), plus concepts/. maskable-check.png is for reference only; don't ship it.
- logo-browser.html plus logo-browser-data/ and logo-browser-shots/: the logo picker mockup. NOT built and NOT in the repo; it's waiting for Ruky's OK.

## Logo picker (next design step)
- Features: league pills, team search (with historical names grouped), type chips, season slider, cards with "Use on cap", and a detail drawer with "Place on front", "Place on side patch" and "Place on back". Also loading, empty and error states, a mobile filter bottom sheet, and the credit in the footer.
- To build it, Finn turns the mockup into the app and wires the "Place on..." buttons to logos.placement (added in migration 008). The mockup uses only the 142 Angels sample logos, so it needs the real data from main.
- Data quirks: the 1961-65 Angels share a team row with today's club, so they get no Historical tag. Some historical logos have no end year and show as "present".

## Open issue (not styling)
- The crown's texture dropdown opens with a blank tile selected instead of "None".
