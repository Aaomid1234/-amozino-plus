const socket = io();
const $ = (id) => document.getElementById(id);
let room = "", userName = "", role = "student", localStream = null;
let peers = new Map();
let micOn = false, cameraOn = false;

const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

$("joinForm").addEventListener("submit", (e) => {
  e.preventDefault();
  userName = $("displayName").value.trim();
  room = $("roomCode").value.trim().toLowerCase().replace(/\s+/g, "-");
  role = $("role").value;
  if (!userName || !room) return;
  $("joinView").classList.add("hidden");
  $("classView").classList.remove("hidden");
  $("classTitle").textContent = "کلاس " + room;
  $("roleLabel").textContent = role === "teacher" ? "معلم" : "دانش‌آموز";
  socket.emit("join-room", { room, name: userName, role });
});

socket.on("user-count", n => $("participantCount").textContent = n.toLocaleString("fa-IR"));
socket.on("room-peers", async list => {
  for (const peer of list) await createPeer(peer.id, true, peer.name);
});
socket.on("peer-joined", async peer => {
  await createPeer(peer.id, false, peer.name);
});
socket.on("peer-left", ({id}) => {
  const pc = peers.get(id);
  if (pc) pc.close();
  peers.delete(id);
  const tile = $("video-" + id);
  if (tile) tile.remove();
});

async function createPeer(id, initiator, name="کاربر") {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection(rtcConfig);
  peers.set(id, pc);
  if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  pc.onicecandidate = e => {
    if (e.candidate) socket.emit("ice-candidate", {to:id, payload:e.candidate});
  };
  pc.ontrack = e => {
    let tile = $("video-" + id);
    if (!tile) {
      tile = document.createElement("div");
      tile.className = "video-tile";
      tile.id = "video-" + id;
      const video = document.createElement("video");
      video.autoplay = true; video.playsInline = true; video.srcObject = e.streams[0];
      const label = document.createElement("span");
      label.className = "video-name"; label.textContent = name;
      tile.append(video, label); $("videoGrid").append(tile);
    } else {
      const video = tile.querySelector("video");
      if (video) video.srcObject = e.streams[0];
    }
  };
  if (initiator) {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("offer", {to:id, payload:pc.localDescription});
  }
  return pc;
}

socket.on("offer", async ({from, payload}) => {
  const pc = await createPeer(from, false);
  await pc.setRemoteDescription(payload);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket.emit("answer", {to:from, payload:pc.localDescription});
});
socket.on("answer", async ({from, payload}) => {
  const pc = peers.get(from);
  if (pc && pc.signalingState !== "stable") await pc.setRemoteDescription(payload);
});
socket.on("ice-candidate", async ({from, payload}) => {
  const pc = peers.get(from);
  if (pc) { try { await pc.addIceCandidate(payload); } catch (e) { console.warn(e); } }
});

async function ensureMedia(kind) {
  try {
    if (!localStream) localStream = await navigator.mediaDevices.getUserMedia({audio:true, video:true});
    const video = $("localVideo"); video.srcObject = localStream;
    localStream.getAudioTracks().forEach(t => t.enabled = micOn);
    localStream.getVideoTracks().forEach(t => t.enabled = cameraOn);
    for (const [id, pc] of peers) {
      const existing = pc.getSenders().map(s => s.track).filter(Boolean);
      localStream.getTracks().forEach(track => {
        if (!existing.some(t => t.kind === track.kind)) pc.addTrack(track, localStream);
      });
    }
    $("mediaStatus").textContent = "دسترسی رسانه فعال شد. برای دیگران، دکمه‌های میکروفون و دوربین را روشن کن.";
  } catch (err) {
    $("mediaStatus").textContent = "دسترسی دوربین/میکروفون داده نشد یا این دستگاه از آن پشتیبانی نمی‌کند.";
    console.error(err);
    throw err;
  }
}
$("micBtn").addEventListener("click", async () => {
  try { await ensureMedia("audio"); micOn = !micOn; localStream.getAudioTracks().forEach(t=>t.enabled=micOn); }
  catch {}
  $("micBtn").classList.toggle("active", micOn);
});
$("cameraBtn").addEventListener("click", async () => {
  try { await ensureMedia("video"); cameraOn = !cameraOn; localStream.getVideoTracks().forEach(t=>t.enabled=cameraOn); }
  catch {}
  $("cameraBtn").classList.toggle("active", cameraOn);
});
$("shareBtn").addEventListener("click", async () => {
  if (!navigator.mediaDevices?.getDisplayMedia) { $("mediaStatus").textContent="اشتراک صفحه در این مرورگر پشتیبانی نمی‌شود."; return; }
  try {
    const display = await navigator.mediaDevices.getDisplayMedia({video:true});
    const track = display.getVideoTracks()[0];
    const localVideo = $("localVideo");
    localVideo.srcObject = display;
    track.onended = () => { localVideo.srcObject = localStream; };
    for (const pc of peers.values()) {
      const sender = pc.getSenders().find(s => s.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
    }
    $("mediaStatus").textContent="اشتراک‌گذاری صفحه فعال است.";
  } catch { $("mediaStatus").textContent="اشتراک‌گذاری صفحه لغو شد."; }
});

$("chatForm").addEventListener("submit", e => {
  e.preventDefault();
  const input = $("chatInput");
  if (input.value.trim()) socket.emit("chat-message", input.value);
  input.value = "";
});
socket.on("chat-message", msg => {
  const empty = document.querySelector(".empty-chat");
  if (empty) empty.remove();
  const item = document.createElement("div");
  item.className = "message" + (msg.name === userName ? " mine" : "");
  const meta = document.createElement("div"); meta.className="message-meta";
  const who = document.createElement("strong"); who.textContent=msg.name + (msg.role==="teacher" ? " · معلم" : "");
  const time = document.createElement("span"); time.textContent=msg.time;
  meta.append(who,time);
  const bubble = document.createElement("div"); bubble.className="message-bubble"; bubble.textContent=msg.text;
  item.append(meta,bubble); $("messages").append(item); $("messages").scrollTop=$("messages").scrollHeight;
});
$("leaveBtn").addEventListener("click", () => location.reload());
window.addEventListener("beforeunload", () => {
  if (localStream) localStream.getTracks().forEach(t=>t.stop());
  peers.forEach(pc=>pc.close());
});
