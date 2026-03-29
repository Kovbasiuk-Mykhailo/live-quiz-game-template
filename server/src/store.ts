import type { WebSocket } from "ws";
import type { User, Game } from "./types.js";

export const users = new Map<string, User>(); // name -> User
export const usersById = new Map<string, User>(); // index -> User
export const games = new Map<string, Game>(); // gameId -> Game
export const gamesByCode = new Map<string, string>(); // room code -> gameId
export const wsToUser = new Map<WebSocket, string>(); // ws -> userName
