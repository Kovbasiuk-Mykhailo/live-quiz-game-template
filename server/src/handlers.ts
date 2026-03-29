import { WebSocket } from "ws";
import type {
  WSMessage,
  RegData,
  CreateGameData,
  JoinGameData,
  StartGameData,
  AnswerData,
  Player,
  User,
  Game,
} from "./types.js";
import {
  send,
  broadcast,
  getParticipants,
  generateId,
  generateCode,
  serializePlayers,
} from "./helpers.js";
import { users, usersById, games, gamesByCode, wsToUser } from "./store.js";
import { sendNextQuestion, endQuestion } from "./game.js";

function handleMessage(ws: WebSocket, raw: string): void {
  let msg: WSMessage;
  try {
    msg = JSON.parse(raw) as WSMessage;
  } catch {
    send(ws, "error", { message: "Invalid JSON" });
    return;
  }

  const { type, data } = msg;
  switch (type) {
    case "reg": {
      registerUser(data as RegData, ws);
      break;
    }

    case "create_game": {
      const user = requireUser(ws);
      if (!user) return;

      createGame(data as CreateGameData, user, ws);
      break;
    }

    case "join_game": {
      const user = requireUser(ws);
      if (!user) return;

      joinGame(data as JoinGameData, user, ws);
      break;
    }

    case "start_game": {
      const user = requireUser(ws);
      if (!user) return;

      startGame(data as StartGameData, user, ws);
      break;
    }

    case "answer": {
      const user = requireUser(ws);
      if (!user) return;

      submitAnswer(data as AnswerData, user, ws);
      break;
    }

    default:
      send(ws, "error", { message: `Unknown message type: ${type}` });
  }
}

function handleClose(ws: WebSocket): void {
  const name = wsToUser.get(ws);
  wsToUser.delete(ws);
  if (!name) return;

  const user = users.get(name);
  if (user?.ws === ws) user.ws = undefined;

  for (const game of games.values()) {
    if (game.status === "finished") continue;
    const idx = game.players.findIndex((p) => p.index === user?.index);
    if (idx === -1) continue;

    game.players.splice(idx, 1);

    const participants = getParticipants(game);
    broadcast(participants, "update_players", serializePlayers(game.players));

    if (
      game.status === "in_progress" &&
      game.players.length > 0 &&
      game.players.every((p) => game.playerAnswers.has(p.index))
    ) {
      endQuestion(game);
    }
    break;
  }
}

function requireUser(ws: WebSocket): User | null {
  const userName = wsToUser.get(ws);
  if (!userName) {
    send(ws, "error", { message: "Not authenticated" });
    return null;
  }
  return users.get(userName)!;
}

function registerUser(data: RegData, ws: WebSocket): void {
  const { name, password } = data;
  if (!name || !password) {
    send(ws, "reg", {
      name: "",
      index: "",
      error: true,
      errorText: "Name and password are required",
    });
    return;
  }

  const existing = users.get(name);
  if (existing) {
    if (existing.password !== password) {
      send(ws, "reg", {
        name: "",
        index: "",
        error: true,
        errorText: "Incorrect password",
      });
      return;
    }
    existing.ws = ws;
    wsToUser.set(ws, name);
    send(ws, "reg", {
      name: existing.name,
      index: existing.index,
      error: false,
      errorText: "",
    });
  } else {
    const index = generateId();
    const user = { name, password, index, ws };
    users.set(name, user);
    usersById.set(index, user);
    wsToUser.set(ws, name);
    send(ws, "reg", { name, index, error: false, errorText: "" });
  }
}

function createGame(data: CreateGameData, user: User, ws: WebSocket): void {
  const { questions } = data;
  if (!questions?.length) {
    send(ws, "error", { message: "Questions are required" });
    return;
  }

  const gameId = generateId();
  let code = generateCode();
  while (gamesByCode.has(code)) code = generateCode();

  const game = {
    id: gameId,
    code,
    hostId: user.index,
    questions,
    players: [] as Player[],
    currentQuestion: 0,
    status: "waiting" as const,
    playerAnswers: new Map<
      string,
      { answerIndex: number; timestamp: number }
    >(),
  } satisfies Game;
  games.set(gameId, game);
  gamesByCode.set(code, gameId);

  send(ws, "game_created", { gameId, code });
}

function joinGame(data: JoinGameData, user: User, ws: WebSocket): void {
  const { code } = data;
  const gameId = gamesByCode.get(code?.toUpperCase());
  if (!gameId) {
    send(ws, "error", { message: "Game not found" });
    return;
  }

  const game = games.get(gameId)!;
  if (game.status !== "waiting") {
    send(ws, "error", { message: "Game has already started" });
    return;
  }

  const alreadyIn = game.players.find((p) => p.index === user.index);
  if (!alreadyIn) {
    const player: Player = {
      name: user.name,
      index: user.index,
      score: 0,
      ws,
    };
    game.players.push(player);
  } else {
    alreadyIn.ws = ws;
  }

  send(ws, "game_joined", { gameId });

  const participants = getParticipants(game);
  broadcast(participants, "player_joined", {
    playerName: user.name,
    playerCount: game.players.length,
  });
  broadcast(participants, "update_players", serializePlayers(game.players));
}

function startGame(data: StartGameData, user: User, ws: WebSocket): void {
  const { gameId } = data;
  const game = games.get(gameId);
  if (!game) {
    send(ws, "error", { message: "Game not found" });
    return;
  }
  if (game.hostId !== user.index) {
    send(ws, "error", { message: "Only the host can start the game" });
    return;
  }
  if (game.status !== "waiting") {
    send(ws, "error", { message: "Game already started" });
    return;
  }

  game.status = "in_progress";
  sendNextQuestion(game);
}

function submitAnswer(data: AnswerData, user: User, ws: WebSocket): void {
  const { gameId, questionIndex, answerIndex } = data;
  const game = games.get(gameId);
  if (!game) {
    send(ws, "error", { message: "Game not found" });
    return;
  }
  if (game.status !== "in_progress") {
    send(ws, "error", { message: "Game is not in progress" });
    return;
  }
  if (questionIndex !== game.currentQuestion) {
    send(ws, "error", { message: "Wrong question" });
    return;
  }
  if (game.playerAnswers.has(user.index)) return;

  game.playerAnswers.set(user.index, {
    answerIndex,
    timestamp: Date.now(),
  });
  send(ws, "answer_accepted", { questionIndex });

  const activePlayers = game.players.filter(
    (p) => p.ws && p.ws.readyState === WebSocket.OPEN,
  );
  if (game.playerAnswers.size >= activePlayers.length) endQuestion(game);
}

export { handleMessage, handleClose };
