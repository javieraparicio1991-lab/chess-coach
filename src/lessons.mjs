// Curated training lessons and starting scenarios

import { INITIAL_FEN } from './chess.mjs';

export const LESSONS = [
  {
    id: 'standard',
    title: 'Partida desde cero',
    category: 'Partida',
    description: 'Empieza una partida completa con entrenamiento en vivo desde la primera jugada.',
    fen: INITIAL_FEN,
    playerColor: 'w',
    goal: 'Controlar el centro, desarrollar tus piezas menores y poner tu rey a salvo.',
  },
  {
    id: 'italian',
    title: 'Apertura Italiana',
    category: 'Aperturas',
    description: 'Aprende las ideas clásicas tras 1.e4 e5 2.Cf3 Cc6 3.Ac4.',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
    playerColor: 'b',
    goal: 'Responder correctamente al ataque sobre f7 desarrollando con naturalidad (Ac5 o Cf6).',
  },
  {
    id: 'scholars-defense',
    title: 'Defender el Mate del Pastor',
    category: 'Defensa',
    description: 'Las blancas amenazan mate en f7 con Dh5 y Ac4. Aprende a castigar la salida prematura de la dama.',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
    playerColor: 'b',
    goal: 'Detener el mate en f7 atacando a la dama blanca sin debilitar tu posición.',
  },
  {
    id: 'knight-fork',
    title: 'Táctica: Horquilla de Caballo',
    category: 'Táctica',
    description: 'Encuentra cómo atacar dos piezas importantes a la vez con un solo salto de caballo.',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    playerColor: 'w',
    goal: 'Aprovecha la debilidad en f7 para crear una amenaza doble decisiva.',
  },
  {
    id: 'pin-tactic',
    title: 'Táctica: La Clavada',
    category: 'Táctica',
    description: 'Inmoviliza una pieza rival delante de su rey o dama y acumula presión sobre ella.',
    fen: 'r1bqk2r/ppp2ppp/2np1n2/2b1p1B1/2B1P3/2NP4/PPP2PPP/R2QK1NR w KQkq - 2 6',
    playerColor: 'w',
    goal: 'Aprovecha que el caballo de f6 está clavado contra la dama de d8.',
  },
  {
    id: 'rook-endgame',
    title: 'Final: Mate con Torre y Rey',
    category: 'Finales',
    description: 'Practica la técnica esencial para acorralar al rey rival en el borde con tu rey y torre.',
    fen: '8/8/8/4k3/8/8/3R4/4K3 w - - 0 1',
    playerColor: 'w',
    goal: 'Usar la torre para cortar al rey enemigo y acercar tu propio rey para dar jaque mate.',
  },
];

export function getLessonById(id) {
  return LESSONS.find((l) => l.id === id) || LESSONS[0];
}
