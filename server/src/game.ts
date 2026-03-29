import type { Game } from "./types.js";
import { broadcast, getParticipants } from "./helpers.js";

const NEXT_QUESTION_DELAY_MS = 3000;

export function sendNextQuestion(game: Game): void {
  const q = game.questions[game.currentQuestion];

  game.playerAnswers = new Map();
  game.questionStartTime = Date.now();
  for (const player of game.players) player.hasAnswered = false;

  broadcast(getParticipants(game), "question", {
    questionNumber: game.currentQuestion + 1,
    totalQuestions: game.questions.length,
    text: q.text,
    options: q.options,
    timeLimitSec: q.timeLimitSec,
  });

  game.questionTimer = setTimeout(
    () => endQuestion(game),
    q.timeLimitSec * 1000,
  );
}

export function endQuestion(game: Game): void {
  if (game.questionTimer) {
    clearTimeout(game.questionTimer);
    game.questionTimer = undefined;
  }

  const q = game.questions[game.currentQuestion];
  const timeLimitMs = q.timeLimitSec * 1000;
  const startTime = game.questionStartTime ?? Date.now();

  const playerResults = game.players.map((player) => {
    const answer = game.playerAnswers.get(player.index);
    if (!answer) {
      return {
        name: player.name,
        answered: false,
        correct: false,
        pointsEarned: 0,
        totalScore: player.score,
      };
    }
    const correct = answer.answerIndex === q.correctIndex;
    const elapsed = answer.timestamp - startTime;
    const timeRemaining = Math.max(0, timeLimitMs - elapsed);
    const pointsEarned = correct
      ? Math.round(1000 * (timeRemaining / timeLimitMs))
      : 0;
    player.score += pointsEarned;
    return {
      name: player.name,
      answered: true,
      correct,
      pointsEarned,
      totalScore: player.score,
    };
  });

  const participants = getParticipants(game);
  broadcast(participants, "question_result", {
    questionIndex: game.currentQuestion,
    correctIndex: q.correctIndex,
    playerResults,
  });

  game.currentQuestion++;

  if (game.currentQuestion >= game.questions.length) {
    game.status = "finished";
    const scoreboard = [...game.players]
      .sort((a, b) => b.score - a.score)
      .map((p, idx) => ({ name: p.name, score: p.score, rank: idx + 1 }));
    broadcast(participants, "game_finished", { scoreboard });
  } else {
    setTimeout(() => sendNextQuestion(game), NEXT_QUESTION_DELAY_MS);
  }
}
