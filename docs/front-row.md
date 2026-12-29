# The front row along the Blue Line

The buildings, walls, plants and ground right beside the Blue Line are placed from notes made by eye, on both
sides, from Aluva to Thrippunithura Terminal. Everything behind them comes from the map and is filled in at random.

Nothing is noted between 22,900 and 23,290 m, just past Vyttila station. That stretch looks as the map has it.

| File | What it does |
|---|---|
| `public/data/frontage.json` | The notes, ordered by distance along the line |
| `src/world/frontagePlan.ts` | Fits the notes to the map: mapped outlines where there are any, free plots elsewhere |
| `src/world/frontageModels.ts` | Shapes for each kind of building, roof, wall and hoarding |
| `src/world/frontageTextures.ts` | Painted textures, invented shop boards and the lettering sheet |
| `src/world/frontage.ts` | Materials, night and rain, and building one stretch at a time |

## Notes

`d` is the side (`L` or `R` when driving to Thrippunithura), `a` and `b` are metres from Aluva, and `r` is metres
from the middle of the road.

- **buildings:** use `t`, floors `f`, depth `dep`, wall and accent colours `w` and `x`, `roof`, details `g`, the
  `trade` of the shops, and the name `n` for landmarks only. `at` is a point inside the mapped outline, if the map has it.
- **edges:** walls, fences, hedges and gates, with height `h`.
- **grounds:** paving, tiles, soil, grass, wild growth or parking between the footpath and the buildings.
- **trees:** kind `t` and height `h`; `n` of them between `a` and `b`.
- **things:** hoardings, masts, bus shelters, transformers and waiting autos.

## Rules

- Hospitals, hotels, malls and places of worship keep their names, in plain lettering. Ordinary shops get an invented
  board of the same trade, never their own name.
- Nothing random stands on the noted strip. `isFront` tells the infill houses and the plants where it is.
- What is modelled by hand (`landmarks.ts`, `brandStores.ts` and the others) comes first; notes that fall on it are skipped.
- `src/world/__tests__/frontagePlan.test.ts` checks for gaps along the line, and that nothing stands on the road, a
  station, the railway or another building.
