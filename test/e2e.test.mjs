// End-to-end smoke test: HTTP Server + Live Agent Bridge round-trip

import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverPath = path.join(rootDir, 'server.mjs');
const coachPath = path.join(rootDir, 'coach.mjs');
const port = 3457;

const srv = spawn('node', [serverPath], {
  env: { ...process.env, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

await new Promise((r) => setTimeout(r, 700));

try {
  // 1. Static HTML & JS served cleanly
  const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  assert.ok(html.includes('Estudio de Ajedrez'), 'index.html should render');

  // 2. Connect live agent via bridge
  execFileSync('node', [coachPath, 'connect'], { stdio: 'inherit' });

  // 3. User plays 1. e4
  const moveRes = await (await fetch(`http://127.0.0.1:${port}/api/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'e2', to: 'e4' }),
  })).json();
  assert.equal(moveRes.ok, true);
  assert.equal(moveRes.move.san, 'e4');

  // 4. Coach CLI reads status and sees 1. e4
  const statusOut = execFileSync('node', [coachPath, 'status'], { encoding: 'utf8' });
  assert.ok(statusOut.includes('1. e4'), 'coach status should include 1. e4');

  // 5. Coach CLI sends live reply with arrow, suggestion, and opponent move e5
  const replyPayload = JSON.stringify({
    title: 'Buena apertura',
    verdict: 'best',
    message: 'Controlas el centro con **e4**.',
    arrows: [{ from: 'g1', to: 'f3', color: 'green', label: 'Plan' }],
    suggestions: [{ uci: 'g1f3', title: 'Desarrollar caballo', reason: 'Ataca e5 y prepara el enroque.' }],
    playMove: 'e5',
  });
  execFileSync('node', [coachPath, 'reply', '--json', replyPayload], { stdio: 'inherit' });

  await new Promise((r) => setTimeout(r, 400));

  // 6. Verify state updated on server
  const st = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
  assert.equal(st.lastMove?.san, 'e5');
  assert.equal(st.arrows.length, 1);
  assert.equal(st.suggestions.length, 1);
  assert.equal(st.agent.connected, true);

  // 7. Test undo + hint offline fallback
  execFileSync('node', [coachPath, 'disconnect'], { stdio: 'inherit' });
  await new Promise((r) => setTimeout(r, 250));
  const hintRes = await (await fetch(`http://127.0.0.1:${port}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'hint' }),
  })).json();
  assert.equal(hintRes.ok, true);
  const stAfterHint = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
  assert.ok(stAfterHint.suggestions.length >= 1, 'Offline fallback should generate suggestions');

  console.log('E2E SMOKE TEST PASSED!');
} finally {
  srv.kill();
}
