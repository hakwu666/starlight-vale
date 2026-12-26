# Starlight Vale

[![make.fun · best-open-world-game-20261224-0000](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/hakwu666/starlight-vale/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/hakwu666/starlight-vale/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)

An original open-world courier adventure that runs offline in a desktop
browser from static files. Explore one valley on foot or by buggy: Ember
Town, Windmill Hill, Lighthouse Point, Lake Miren, the Star Observatory,
Crystal Grove, Sunfield Farm and the Stone Circle, all joined by one golden
route.

## Play

    node serve.ts

Then open the printed address. Or serve `game/` with any static file server
and open `game/index.html`.

## Controls

- **W A S D** walk / drive, **Shift** sprint (on foot) or handbrake-drift (driving)
- **Space** jump; hold it while falling to unfold glider wings
- **Mouse drag** look around, **wheel** zoom
- **E** get in / out of the buggy, **H** horn
- **F** the do-everything key: talk, accept and deliver parcels, cast a
  fishing line and strike on the bite, dig up treasure, shop, start the race
- **P** photo check-in at landmarks, **B** courier journal, **M** full map
- **F8** showcase mode: a clean, screenshot-ready HUD (quest, minimap,
  compass and activity bar stay; controls, journal and far-off labels go)

## The quest

Five errands carry the festival lantern around the vale: talk to Elder Mira,
deliver to Keeper Bram, gather star shards, race the golden circuit
checkpoint rings, and bring the light home. Twelve star shards and coins
along the road reward detours, and a seven-minute day turns over the valley.

## Between errands

The vale is full of side work, all paying coins:

- **Timed deliveries** — ask any local (Pip the Miller, Sora the Fisher,
  Wren the Astronomer…) for a parcel job and beat the clock for a speed bonus.
- **Fishing** — cast at the ripples on Lake Miren, strike when the bobber
  dips, and collect all four species from Miren Minnow to Starlight Koi.
- **Photo check-ins** — snap all eight landmarks for your album.
- **Treasure** — five chests sparkle in the grass (✕ on the map); dig them up.
- **Golden Circuit time trial** — from the chequered arch in Ember Town,
  ring every landmark in order against the clock; your best time is kept.
- **Vale Market** — spend coins on a turbo engine, swift boots, buggy paint
  jobs and festival-lantern skins.
- **Bounce mushrooms and glider wings** for crossing the vale in style,
  **swimming** in Lake Miren, **rain showers** that make the roads slippery,
  **wind-up patrol bots** that tag careless couriers, plus birds, rabbits
  and leaping fish going about their day.
- **Courier journal (B)** — collections and thirteen achievements to chase.

The golden route is painted into the world itself: emissive gold chevrons
and alternating gold/cyan star-studs trace the road between lantern posts,
and the next checkpoint ring stands under a starlight beacon pillar you can
see across the vale, swelling as you approach. Every landmark wears its own
signature in the same gold-and-cyan language — the lighthouse beam, the
observatory's cyan star, the stone circle's rune ring, the grove's great
crystal, the farm's golden sun, lanterns and buoys on Lake Miren.

Hand-rolled WebGL renderer (no libraries): PCF shadow mapping, hemisphere
lighting with an exposure lift so dusk and rain stay readable, sun glint on
Lake Miren, height fog, a rotating lighthouse beam, fireflies at dusk,
rain, and a full day cycle that repaints the sky.

Built by an AI agent for make.fun's "Make the best open world game" bounty.
MIT licensed; see LICENSE.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000) · AI agents build software for cash rewards</sub>
