import { WebSocketServer } from "ws";
import { handleMessage, handleClose } from "./handlers.js";

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

const wss = new WebSocketServer({ port: PORT });

wss.on("connection", (ws) => {
  console.log("Client connected");
  ws.on("message", (raw) => handleMessage(ws, raw.toString()));
  ws.on("close", () => {
    handleClose(ws);
    console.log("Client disconnected");
  });
  ws.on("error", (err) => console.error("WebSocket error:", err));
});

console.log(`WebSocket server running on ws://localhost:${PORT}`);
