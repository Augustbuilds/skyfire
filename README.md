# Skyfire

An [innocrafted codes](https://github.com/Augustian24/innocrafted-codes) design skill by [@Augustbuilds](https://x.com/Augustbuilds). Built with GPT.

A realistic jet flight and dogfight game in the browser. Fly a PBR F-14 Tomcat or F-22 Raptor over a 44 × 44 km island
and take on waves of AI MiG-29s. **[Play it live](https://codes.innocrafted.com/play/skyfire/)**.

![An F-14 Tomcat over the island](examples/f14-tomcat/poster.webp)

## Use the skill

Give your coding assistant [SKILL.md](SKILL.md) when starting a flight game. To use it in a chat, copy an example's JSON and
replace the title and scene with your idea.

| Example | JSON prompt |
|---|---|
| F-14 Tomcat | [f14-tomcat.json](examples/f14-tomcat/f14-tomcat.json) |
| Island Dogfight | [island-dogfight.json](examples/island-dogfight/island-dogfight.json) |

## Run the game

```bash
cd skills/skyfire/source
npm install && npm run dev      # http://localhost:5173
```

Controls, recording tips and the build are in the [game's README](source/README.md).

## Credits

Aircraft models by manilov.ap (Sketchfab, CC BY 4.0), sky by Poly Haven (CC0), terrain textures by ambientCG (CC0),
three.js (MIT). Full list: [CREDITS.md](source/CREDITS.md). Code: [MIT licence](LICENSE).
