const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

io.on("connection", (socket) => {
  socket.on("join-room", ({ room, name, role }) => {
    if (!room || !name || !role) return;
    socket.join(room);
    socket.data.room = room;
    socket.data.name = String(name).slice(0, 40);
    socket.data.role = role === "teacher" ? "teacher" : "student";

    socket.to(room).emit("peer-joined", {
      id: socket.id,
      name: socket.data.name,
      role: socket.data.role
    });

    const peers = [...(io.sockets.adapter.rooms.get(room) || [])]
      .filter(id => id !== socket.id)
      .map(id => {
        const peer = io.sockets.sockets.get(id);
        return { id, name: peer?.data.name || "کاربر", role: peer?.data.role || "student" };
      });
    socket.emit("room-peers", peers);
    io.to(room).emit("user-count", io.sockets.adapter.rooms.get(room)?.size || 1);
  });

  socket.on("chat-message", (message) => {
    const room = socket.data.room;
    if (!room || typeof message !== "string" || !message.trim()) return;
    io.to(room).emit("chat-message", {
      name: socket.data.name || "کاربر",
      role: socket.data.role || "student",
      text: message.trim().slice(0, 1000),
      time: new Date().toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" })
    });
  });

  // WebRTC signaling: audio/video media stays peer-to-peer, not on this server.
  for (const event of ["offer", "answer", "ice-candidate"]) {
    socket.on(event, ({ to, payload }) => {
      if (to && payload) io.to(to).emit(event, { from: socket.id, payload });
    });
  }

  socket.on("disconnect", () => {
    const room = socket.data.room;
    if (room) {
      socket.to(room).emit("peer-left", { id: socket.id, name: socket.data.name || "کاربر" });
      io.to(room).emit("user-count", Math.max(0, io.sockets.adapter.rooms.get(room)?.size || 0));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Amozino Plus running on http://localhost:${PORT}`));
