# Chess Coach

**English** · [Español](README.es.md)

A chess learning studio where an AI agent watches your board and coaches you live: it comments on your moves, draws arrows, suggests ideas and lets you take back a blunder before you pay for it.

![The agent commenting on an Italian Game, with arrows and suggested moves](docs/coach.png)

It is written in plain JavaScript with **no dependencies**, including the chess rules and the engine. The interface is in Spanish.

## Features

- **Live coaching.** Any AI agent that can run terminal commands can connect, see each move with its analysis, and reply on the board.
- **Works without an agent too.** The built-in engine rates your moves, gives hints and points out undefended pieces.
- **Take-back moments.** After a serious mistake, the game pauses and offers to undo it.
- **Three modes.** Play against the coach, play a bot with the coach on your side, or practice freely.
- **Guided lessons.** Italian Game, stopping Scholar's Mate, forks, pins and the rook endgame.

![The built-in engine flags a blunder and offers to undo it](docs/blunder.png)

## Getting started

Requires Node.js 18 or later. There is nothing to install.

```bash
git clone https://github.com/javieraparicio1991-lab/chess-coach.git
cd chess-coach
node server.mjs
```

Open http://localhost:3456 and make a move.

## Connecting an AI agent

Open an agent with terminal access, such as Claude Code or Gemini CLI, in the project folder and ask it to coach you using these commands:

| Command | What it does |
|---|---|
| `node coach.mjs connect` | Shows the agent as connected |
| `node coach.mjs wait` | Waits for your next move or question and prints the analysis |
| `node coach.mjs reply answer.json` | Sends a comment, arrows, suggestions or a move |
| `node coach.mjs status` | Prints the current position |
| `node coach.mjs disconnect` | Hands control back to the built-in engine |

Example `answer.json`:

```json
{
  "verdict": "best",
  "title": "Italian Game!",
  "message": "Your bishop on **c4** is aiming at **f7**.",
  "arrows": [{ "from": "c4", "to": "f7", "color": "red", "label": "Pressure" }],
  "suggestions": [{ "uci": "e1g1", "title": "Castle", "reason": "Gets your king to safety." }],
  "playMove": "Bc5"
}
```

## How it works

```mermaid
flowchart LR
    B["Browser"] -- "moves (HTTP)" --> S["server.mjs"]
    S -- "live updates (SSE)" --> B
    S -- "events" --> F[(".chess-bridge/")]
    F --> C["coach.mjs"]
    C -- "replies" --> F
    F --> S
    C <--> A["AI agent"]
```

- `src/chess.mjs`: rules, legal moves, FEN and move notation.
- `src/evaluator.mjs`: alpha-beta search, move rating and detection of undefended pieces.
- `src/bridge.mjs`: the agent and the server talk through local files, so no API key is needed.

The engine looks only a few moves ahead. It is meant for learning, not for strong play.

## Tests

```bash
npm test          # rules (perft), notation and evaluator
npm run test:e2e  # server and agent, end to end
```

## License

Code under the [MIT](LICENSE) license. The piece drawings in `public/pieces.js` are adapted from the set by [Colin M. L. Burnett](https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces), under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
