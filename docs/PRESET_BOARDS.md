# Preset Board Reference

> **Authoritative source**:
> [`packages/game-engine/src/games/werewolf/domain/models/Template.ts`](../packages/game-engine/src/games/werewolf/domain/models/Template.ts)
> — `PRESET_TEMPLATES`
>
> Currently **28** preset boards in total, all 12-player configurations (Treasure Master / Thief+Cupid / Cursed Fox+Crow include bottom/reserve cards).

---

The picker and encyclopedia use the same [display order](../packages/web/src/games/werewolf/screens/ConfigScreen/configHelpers.ts): category, then ascending [strategy difficulty](../packages/web/src/games/werewolf/components/BoardStrategy/boardStrategyData.ts), then the editorial tie order below. Registry indices and release chronology are independent.

## Classic (经典) — 6 boards

| Board Name              | Villager | Wolves                | Gods                              |
| ----------------------- | -------- | --------------------- | --------------------------------- |
| Seer+Witch+Hunter+Idiot | ×4       | wolf ×4               | seer, witch, hunter, idiot        |
| Wolf King+Guard         | ×4       | wolf ×3, darkWolfKing | seer, witch, hunter, guard        |
| Wolf Queen+Guard        | ×4       | wolf ×3, wolfQueen    | seer, witch, knight, guard        |
| White Wolf King+Guard   | ×4       | wolf ×3, wolfKing     | seer, witch, hunter, guard        |
| Wolf King+Dreamcatcher  | ×4       | wolf ×3, darkWolfKing | seer, witch, hunter, dreamcatcher |
| Wolf King+Magician      | ×4       | wolf ×3, darkWolfKing | seer, witch, hunter, magician     |

## Advanced (进阶) — 6 boards

Includes advanced roles, requires some gameplay experience.

| Board Name               | Villager | Wolves                | Gods                                 |
| ------------------------ | -------- | --------------------- | ------------------------------------ |
| Blood Moon Hunter        | ×4       | wolf ×3, bloodMoon    | seer, witch, idiot, witcher          |
| Hidden Wolf+Crow         | ×4       | wolf ×3, hiddenWolf   | seer, witch, hunter, crow            |
| Nightmare+Guard          | ×4       | wolf ×3, nightmare    | seer, witch, hunter, guard           |
| Gargoyle+GraveyardKeeper | ×4       | wolf ×3, gargoyle     | seer, witch, hunter, graveyardKeeper |
| Spirit Knight            | ×4       | wolf ×3, spiritKnight | seer, witch, hunter, guard           |
| Wolf Robot+Psychic       | ×4       | wolf ×3, wolfRobot    | psychic, witch, hunter, guard        |

## Special (特色) — 9 boards

Unique mechanic combinations offering different gameplay experiences.

| Board Name        | Villager | Wolves                    | Gods / Special                              |
| ----------------- | -------- | ------------------------- | ------------------------------------------- |
| Wolf Girl         | ×4       | wolf ×3, wolfGirl         | seer, poisoner, hunter, guard               |
| Scarlet Bee Dance | ×4       | wolf ×3, scarletWolfKing  | seer, witch, guard, beeHunter               |
| Mirror Seer       | ×3       | wolf ×3, darkWolfKing     | seer, mirrorSeer, witch, guard, knight      |
| Awakened Gargoyle | ×4       | wolf ×2, awakenedGargoyle | seer, witch, hunter, guard, graveyardKeeper |
| All-In            | ×4       | wolf ×3, warden           | seer, witch, hunter, dreamcatcher           |
| Eternal Order     | ×4       | wolf ×3, eclipseWolfQueen | seer, witch, guard, sequencePrince          |
| Seed Wolf+Knight  | ×4       | wolf ×3, seedWolf         | seer, witch, knight, guard                  |
| Pure White+Shadow | ×4       | wolf ×3, wolfWitch        | guard, witch, hunter, pureWhite             |
| Masquerade        | ×4       | wolf ×3, masquerade       | seer, witch, dancer, idiot                  |

## Multi-party (多方) — 7 boards

Includes third-party faction roles, adding faction-level strategy.

| Board Name                  | Villager | Wolves                | Gods                                               | Third Party / Reserve Cards       |
| --------------------------- | -------- | --------------------- | -------------------------------------------------- | --------------------------------- |
| Seer+Witch+Hunter+Slacker   | ×3       | wolf ×4               | seer, witch, hunter, idiot                         | slacker                           |
| Seer+Witch+Hunter+WildChild | ×4       | wolf ×3               | seer, witch, hunter, idiot                         | wildChild                         |
| Piper                       | ×3       | wolf ×4               | seer, witch, hunter, guard                         | piper                             |
| Cursed Fox+Crow             | ×4       | wolf ×2, darkWolfKing | seer, witch, hunter, crow                          | cursedFox                         |
| Treasure Master             | ×5       | wolf ×3, darkWolfKing | psychic, poisoner, hunter, dreamcatcher, maskedMan | treasureMaster (+3 reserve cards) |
| Shadow+Avenger              | ×2       | wolf ×3               | seer, witch, guard                                 | shadow, avenger, slacker          |
| Thief+Cupid                 | ×5       | wolf ×3               | seer, witch, hunter, idiot                         | thief (+2 reserve cards), cupid   |

---

## Maintenance Notes

- Update this document when adding new boards (refer to `.agents/skills/new-board/SKILL.md`)
- Board names do not include player count suffix (player count is derived from `roles.length`)
- Special roles do not repeat (except `villager` / `wolf`)
- `treasureMaster` requires 3 additional reserve cards; `thief` requires 2 additional reserve cards
