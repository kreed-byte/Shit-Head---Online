const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { GameRoom } = require('./gameLogic');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = new Map();

io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id}`);

  socket.on('joinRoom', ({ roomId, playerName }) => {
    let room = rooms.get(roomId);
    if (!room) {
      room = new GameRoom(roomId);
      rooms.set(roomId, room);
    }

    if (room.addPlayer(socket.id, playerName)) {
      socket.join(roomId);
      socket.roomId = roomId;
      io.to(roomId).emit('roomUpdate', room.getPublicState());
    } else {
      socket.emit('errorMessage', 'Room is full or game has already started.');
    }
  });

  socket.on('startGame', () => {
    const room = rooms.get(socket.roomId);
    if (room && room.startGame()) {
      io.to(room.roomId).emit('gameStarted');
      syncState(room);
    }
  });

  socket.on('playCards', ({ cardIds, source }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;

    const result = room.playCards(socket.id, cardIds, source);
    if (!result.success) {
      socket.emit('errorMessage', result.message);
    } else {
      syncState(room, result.message);
    }
  });

  socket.on('pickUpPile', () => {
    const room = rooms.get(socket.roomId);
    if (!room) return;

    const result = room.pickUpPile(socket.id);
    if (!result.success) {
      socket.emit('errorMessage', result.message);
    } else {
      syncState(room, result.message);
    }
  });

  socket.on('disconnect', () => {
    if (socket.roomId) {
      const room = rooms.get(socket.roomId);
      if (room) {
        room.removePlayer(socket.id);
        io.to(socket.roomId).emit('roomUpdate', room.getPublicState());
        if (room.players.length === 0) rooms.delete(socket.roomId);
      }
    }
  });
});

function syncState(room, statusMessage = '') {
  // Broadcast public board to everyone
  io.to(room.roomId).emit('boardUpdate', {
    ...room.getPublicState(),
    statusMessage
  });

  // Send private cards to each respective player
  for (let player of room.players) {
    io.to(player.id).emit('privateCards', {
      hand: player.hand,
      faceDown: player.faceDown
    });
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Shithead Server running on http://localhost:${PORT}`));