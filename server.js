const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const crypto = require('crypto');
const QRCode = require('qrcode');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Simple in-memory sessions (not for production)
const sessions = new Map();

function genToken(len=8){
  return crypto.randomBytes(Math.ceil(len/2)).toString('hex').slice(0,len);
}

app.post('/create-session', async (req, res) => {
  const id = genToken(6);
  const token = genToken(20);
  const expiresAt = Date.now() + 1000*60*60; // 1 hour
  sessions.set(id, { token, expiresAt });
  const streamUrl = `${req.protocol}://${req.get('host')}/stream.html?room=${id}&token=${token}`;
  const viewUrl = `${req.protocol}://${req.get('host')}/view.html?room=${id}`;
  const qr = await QRCode.toDataURL(streamUrl);
  res.json({ id, token, streamUrl, viewUrl, qr });
});

io.on('connection', (socket) => {
  console.log('socket connected', socket.id);

  socket.on('join-room', (room, role, token) => {
    // basic token check for streamer
    if(role === 'streamer'){
      const s = sessions.get(room);
      if(!s || s.token !== token || s.expiresAt < Date.now()){
        socket.emit('session-invalid');
        return;
      }
    }
    socket.join(room);
    socket.data.room = room;
    socket.data.role = role;
    console.log(`${socket.id} joined ${room} as ${role}`);

    if (role === 'viewer') {
      socket.to(room).emit('viewer-joined');
    }
  });

  socket.on('offer', (room, offer) => {
    socket.to(room).emit('offer', offer);
  });

  socket.on('answer', (room, answer) => {
    socket.to(room).emit('answer', answer);
  });

  socket.on('ice-candidate', (room, candidate) => {
    socket.to(room).emit('ice-candidate', candidate);
  });

  // remote-control handshake
  socket.on('request-remote', (room) => {
    socket.to(room).emit('remote-request');
  });

  socket.on('remote-response', (room, accepted) => {
    io.to(room).emit('remote-response', accepted);
  });

  socket.on('remote-event', (room, event) => {
    socket.to(room).emit('remote-event', event);
  });

  socket.on('disconnect', () => {
    console.log('socket disconnected', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server listening on', PORT));
