# Nanoleaf voor Stream Deck

Stream Deck-plugin voor een of meer Nanoleaf PC Screen Mirror Lightstrips (NL82K2) en Nanoleaf Lines, op Windows.
Vereist Stream Deck 7.1 of nieuwer.

## Installeren

1. [Download de plugin](https://github.com/LelieIT/nanoleaf-streamdeck/raw/main/download/com.nanoleafusb.strips.streamDeckPlugin) (versie 1.3).
2. Dubbelklik op het bestand en bevestig in de Stream Deck-app.
3. Sleep een actie uit de groep **Nanoleaf** naar een toets of draaiknop.

Zelf bouwen is niet nodig. Voor de Lines volgt daarna eenmalig koppelen, zie hieronder.

Acties: aan/uit, helderheid, kleur, schermspiegeling en een draaiknop voor de Stream Deck +.

De Lines hebben eigen acties: aan/uit, helderheid, kleur, scène en een draaiknop.

## Lines koppelen

De Lines werken via wifi met hun lokale API (poort 16021), los van de Nanoleaf Desktop-app.

1. Houd de aan/uit-knop op de Lines 5 tot 7 seconden vast tot het lampje knippert.
2. Klik binnen 30 seconden op **Koppelen** in de instellingen van een Lines-actie.

Wordt de lamp niet gevonden, vul dan het IP-adres in. De sleutel staat in de instellingen van de
plugin op deze pc. Krijgt de lamp later een ander adres, dan zoekt de plugin hem zelf weer op.

## Route van de strips

- Nanoleaf Desktop open met MCP-server aan: opdrachten gaan via de app (`127.0.0.1:15765`).
- App dicht: rechtstreeks via USB.
- App open zonder MCP: de plugin stuurt niets en toont "Sluit app". De app stuurt continu beelden
  en een opdracht daartussen wordt door de strip als kleur gelezen.

Een vaste kleur werkt alleen met de app dicht.

## Zelf bouwen

```bash
npm ci
npm run build
npm test
npm run pack
```

Het installatiebestand komt in `dist/`. Kopieer het bij een nieuwe versie naar `download/`. `npm run build` tekent ook de pictogrammen en heeft
Playwright nodig; `node scripts/build.mjs` bouwt alleen de code. De tests gebruiken nagebootste strips.

## Bestanden

- `src/protocol.js`: USB-berichten
- `src/strips.js`: strips, nummering en beide routes
- `src/lines.js`: Lines via wifi, zoeken en koppelen
- `src/desktop.js`: verbinding met Nanoleaf Desktop
- `src/render.js`: knoppen en schermpje
- `src/plugin.js`: acties in Stream Deck

Het protocol is gecontroleerd met de projecten rimlight (Torumi), nanoleaf-usb (The-Doolittle)
en streamdeck-nanoleaf-mcp (andrew427dev).
