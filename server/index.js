const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Serve index.html for all routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Generate a new room ID
app.get('/api/room', (req, res) => {
  res.json({ roomId: uuidv4().slice(0, 8) });
});

// Track active rooms and users
const rooms = {};

io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id}`);

  // Join a room
  socket.on('join-room', ({ roomId, userName, userType }) => {
    socket.join(roomId);

    if (!rooms[roomId]) rooms[roomId] = [];
    rooms[roomId].push({ id: socket.id, userName, userType });

    console.log(`${userName} (${userType}) joined room: ${roomId}`);

    // Notify others in the room
    socket.to(roomId).emit('user-joined', {
      userId: socket.id,
      userName,
      userType
    });

    // Send existing users list to the new joiner
    const existingUsers = rooms[roomId].filter(u => u.id !== socket.id);
    socket.emit('existing-users', existingUsers);
  });

  // WebRTC Signaling: Offer
  socket.on('offer', ({ to, offer }) => {
    socket.to(to).emit('offer', { from: socket.id, offer });
  });

  // WebRTC Signaling: Answer
  socket.on('answer', ({ to, answer }) => {
    socket.to(to).emit('answer', { from: socket.id, answer });
  });

  // WebRTC Signaling: ICE Candidate
  socket.on('ice-candidate', ({ to, candidate }) => {
    socket.to(to).emit('ice-candidate', { from: socket.id, candidate });
  });

  // Sign language detection result — broadcast to room
  socket.on('sign-detected', ({ roomId, text, confidence, sentence, words, category }) => {
    socket.to(roomId).emit('sign-detected', {
      from: socket.id,
      text,
      confidence,
      sentence: sentence || '',
      words: words || [],
      category: category || '',
      timestamp: new Date().toISOString()
    });
  });

  // Chat message
  socket.on('chat-message', ({ roomId, message, userName }) => {
    io.to(roomId).emit('chat-message', {
      from: socket.id,
      userName,
      message,
      timestamp: new Date().toISOString()
    });
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    for (const roomId in rooms) {
      const idx = rooms[roomId].findIndex(u => u.id === socket.id);
      if (idx !== -1) {
        const [user] = rooms[roomId].splice(idx, 1);
        io.to(roomId).emit('user-left', { userId: socket.id, userName: user.userName });
        if (rooms[roomId].length === 0) delete rooms[roomId];
        break;
      }
    }
    console.log(`User disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🚀 SignBridge server running at http://localhost:${PORT}\n`);
});