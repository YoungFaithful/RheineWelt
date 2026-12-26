# People in costume, and figures of papier-mâché, for events

`src/game/events/shared/`. Used by carnival; other events import it and bring their own pieces.

| File | What |
|---|---|
| `crowd/index.ts` | `Crowds.make(figures, options)`, `lot(name, people)`, `update(dt, camera)` once per picture |
| `crowd/moves.ts` | what people do: a clip of the figures' pack with limbs aimed over it (`Move`, `Aim`) |
| `crowd/costumes.ts`, `crowd/wear.ts` | who goes as what; hats, wigs, capes, instruments, sewn from simple bodies (`Sewing`) |
| `sculpt.ts` | figures from lumps that melt into each other, written as data |
| `paint.ts` | one mesh and one material for everything painted that does not walk; boards with letters |
| `confetti.ts` | scraps of paper in the air |

## A caller's own pieces

```ts
const crowds = await Crowds.make(figures, {
  kinds: ['man_senior', 'woman_senior'],
  moves: { lantern: { clip: 'walk', seconds: 'clip', arms: (aim) => { aim('R_UpperArm', 0.3, -0.6, -0.7); aim('R_Forearm', 0, 0.2, -1); } } },
  wear: { lantern: () => new Sewing('right').add(ball(0.12), 'glow #ff9a2e', [0, 0.1, -0.5]) },
  costumes: { marcher: costume(['#24479a', '#f2efe7'], 'uniform', ['#f2efe7', '#1c1b20'], 'plain', ['lantern']) },
});
crowds.glow = 2; // paint `glow …`: 0 by day
```

`aim` takes `R_`/`L_` with `UpperArm`, `Forearm`, `Thigh`, `Calf`; directions are in the figure's frame (it faces −z).

No arm of a crowd may be straight in space (`wrongMoments`) nor look straight in a picture from any side (`straightViews`):
keep the elbow well below the shoulder. Test every movement of your own with both. Only performers (`stage: true`) are free.

## Walking columns

Set `x`, `y`, `z`, `heading` of the people of a lot and call `lot.moved()`, every picture if you like: it writes one
table. With move `walk` or `march`, `crowds.walk(kind) * pace` is the ground speed at which feet do not slide. If the
column changes its speed, set `pace` 0 and drive the step by the way walked: `chance = (metres / (crowds.stride(kind) *
size)) % 1`. Whoever has a part to play gets `star: true` and keeps the finest body.

## The player among them

`crowds.aside(player.getPosition())` once per picture: people on his floor step aside where he walks; `null` = nobody does.

## Cost

One shader program and one for shadows, however many callers. One drawing per kind of figure or piece of clothing and
distance step. People out of the picture are not drawn; bodies get coarser at 4, 10 and 19 m, heads less than coats, and from 10 m on only a
simple stand-in throws a shadow. Nearer bodies throw the shadow of the next coarser one. Each `Crowds` learns its movements anew (figures × moments) and has room for 9,216
people: make it once, while the game loads.
