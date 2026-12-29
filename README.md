# Nanoleaf USB-strips voor Stream Deck

Stream Deck-plugin voor een of meer Nanoleaf PC Screen Mirror Lightstrips (NL82K2) op Windows.
Vereist Stream Deck 7.1 of nieuwer.

Acties: aan/uit, helderheid, kleur, schermspiegeling en een draaiknop voor de Stream Deck +.

## Route

- Nanoleaf Desktop open met MCP-server aan: opdrachten gaan via de app (`127.0.0.1:15765`).
- App dicht: rechtstreeks via USB.
- App open zonder MCP: de plugin stuurt niets en toont "Sluit app". De app stuurt continu beelden
  en een opdracht daartussen wordt door de strip als kleur gelezen.

Een vaste kleur werkt alleen met de app dicht.

## Bouwen

```bash
npm ci
npm run build
npm test
npm run pack
```

Het installatiebestand komt in `dist/`. `npm run build` tekent ook de pictogrammen en heeft
Playwright nodig; `node scripts/build.mjs` bouwt alleen de code. De tests gebruiken nagebootste strips.

## Bestanden

- `src/protocol.js`: USB-berichten
- `src/strips.js`: strips, nummering en beide routes
- `src/desktop.js`: verbinding met Nanoleaf Desktop
- `src/render.js`: knoppen en schermpje
- `src/plugin.js`: acties in Stream Deck

Het protocol is gecontroleerd met de projecten rimlight (Torumi), nanoleaf-usb (The-Doolittle)
en streamdeck-nanoleaf-mcp (andrew427dev).
