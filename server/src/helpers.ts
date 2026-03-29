import { WebSocket } from "ws";
import type { WSMessage, Game, Player } from "./types.js";
import { usersById } from "./store.js";

export const generateId = (): string => Math.random().toString(36).slice(2, 10);

export const generateCode = (): string =>
  Math.random().toString(36).slice(2, 8).toUpperCase();

export function send(ws: WebSocket, type: string, data: unknown): void {
  ws.send(JSON.stringify({ type, data, id: 0 } satisfies WSMessage));
}

export function broadcast(
  targets: WebSocket[],
  type: string,
  data: unknown,
): void {
  const raw = JSON.stringify({ type, data, id: 0 } satisfies WSMessage);
  for (const ws of targets) {
    if (ws.readyState === WebSocket.OPEN) ws.send(raw);
  }
}

export function serializePlayers(
  players: Player[],
): Pick<Player, "name" | "index" | "score">[] {
  return players.map(({ name, index, score }) => ({ name, index, score }));
}

export function getParticipants(game: Game): WebSocket[] {
  const set = new Set<WebSocket>();
  for (const player of game.players) {
    if (player.ws?.readyState === WebSocket.OPEN) set.add(player.ws);
  }
  const host = usersById.get(game.hostId);
  if (host?.ws?.readyState === WebSocket.OPEN) set.add(host.ws);
  return [...set];
}
