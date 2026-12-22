# Chess Coach

[English](README.md) · **Español**

Un estudio para aprender ajedrez en el que un agente de IA mira tu tablero y te entrena en vivo: comenta tus jugadas, dibuja flechas, propone ideas y te deja deshacer un error grave antes de pagarlo.

![El agente comenta una Apertura Italiana, con flechas y jugadas recomendadas](docs/coach.png)

Está hecho en JavaScript puro y **sin dependencias**, incluidas las reglas del ajedrez y el motor.

## Qué hace

- **Entrenador en vivo.** Cualquier agente de IA que pueda usar la terminal se conecta, ve cada jugada con su análisis y responde sobre el tablero.
- **También funciona sin agente.** El motor incluido valora tus jugadas, da pistas y avisa de las piezas sin defensa.
- **Momentos de aprendizaje.** Tras un error serio, la partida se para y te ofrece deshacerlo.
- **Tres modos.** Jugar contra el entrenador, jugar contra un bot con el entrenador de tu lado, o practicar libremente.
- **Lecciones guiadas.** Apertura Italiana, defensa del Mate del Pastor, horquilla, clavada y final de torre.

![El motor incluido detecta un error grave y ofrece deshacerlo](docs/blunder.png)

## Cómo empezar

Necesita Node.js 18 o posterior. No hay que instalar nada más.

```bash
git clone https://github.com/javieraparicio1991-lab/chess-coach.git
cd chess-coach
node server.mjs
```

Abre http://localhost:3456 y haz una jugada.

## Conectar un agente de IA

Abre en la carpeta del proyecto un agente con acceso a la terminal, como Claude Code o Gemini CLI, y pídele que te entrene con estos comandos:

| Comando | Qué hace |
|---|---|
| `node coach.mjs connect` | Muestra al agente como conectado |
| `node coach.mjs wait` | Espera tu próxima jugada o pregunta y muestra el análisis |
| `node coach.mjs reply respuesta.json` | Envía un comentario, flechas, sugerencias o una jugada |
| `node coach.mjs status` | Muestra la posición actual |
| `node coach.mjs disconnect` | Devuelve el control al motor incluido |

Ejemplo de `respuesta.json`:

```json
{
  "verdict": "best",
  "title": "¡Apertura Italiana!",
  "message": "Tu alfil en **c4** apunta a **f7**.",
  "arrows": [{ "from": "c4", "to": "f7", "color": "red", "label": "Presión" }],
  "suggestions": [{ "uci": "e1g1", "title": "Enrocar", "reason": "Pone tu rey a salvo." }],
  "playMove": "Bc5"
}
```

## Cómo funciona

```mermaid
flowchart LR
    B["Navegador"] -- "jugadas (HTTP)" --> S["server.mjs"]
    S -- "cambios en vivo (SSE)" --> B
    S -- "eventos" --> F[(".chess-bridge/")]
    F --> C["coach.mjs"]
    C -- "respuestas" --> F
    F --> S
    C <--> A["Agente de IA"]
```

- `src/chess.mjs`: reglas, jugadas legales, FEN y notación.
- `src/evaluator.mjs`: búsqueda alfa-beta, valoración de jugadas y detección de piezas sin defensa.
- `src/bridge.mjs`: el agente y el servidor se comunican con archivos locales, así que no hace falta clave de API.

El motor solo mira unas pocas jugadas por delante: sirve para aprender, no para jugar a alto nivel.

## Tests

```bash
npm test          # reglas (perft), notación y evaluador
npm run test:e2e  # servidor y agente, de principio a fin
```

## Licencia

Código bajo licencia [MIT](LICENSE). Los dibujos de las piezas de `public/pieces.js` están adaptados del juego de [Colin M. L. Burnett](https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces), con licencia [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
