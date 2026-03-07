// ── SignBridge App ──
let socket = null;
let currentRoom = null;
let currentUser = null;
let selectedUserType = null;
let aiEnabled = false;
let modelLoaded = false;
let micEnabled = true;
let camEnabled = true;

// ── Lobby ──

function selectUserType(type) {
  selectedUserType = type;
  document.querySelectorAll('.user-type-card').forEach(c => c.classList.remove('selected'));
  document.querySelector(`[data-type="${type}"]`).classList.add('selected');
}

async function generateRoom() {
  try {
    const res = await fetch('/api/room');
    const { roomId } = await res.json();
    document.getElementById('room-id').value = roomId;
  } catch (err) {
    alert('Could not generate room ID. Is the server running?');
  }
}

async function joinRoom() {
  const name = document.getElementById('user-name').value.trim();
  const roomId = document.getElementById('room-id').value.trim();

  if (!name) return alert('Please enter your name.');
  if (!roomId) return alert('Please enter or generate a Room ID.');
  if (!selectedUserType) return alert('Please select how you communicate.');

  currentUser = { name, type: selectedUserType };
  currentRoom = roomId;

  // Switch screens
  document.getElementById('lobby-screen').classList.remove('active');
  document.getElementById('call-screen').classList.add('active');
  document.getElementById('nav-room-id').textContent = roomId;
  document.getElementById('local-label').textContent = name + ' (You)';

  const typeBadge = document.getElementById('local-type-badge');
  typeBadge.textContent = selectedUserType === 'nonverbal' ? '🤟 Sign' : '🎤 Verbal';
  typeBadge.className = `badge ms-2 ${selectedUserType === 'nonverbal' ? 'bg-primary' : 'bg-success'}`;

  // Setup socket
  socket = io();
  setupSocketListeners();

  // Get camera/mic
  try {
    await WebRTCManager.getLocalStream();
    WebRTCManager.init(socket, roomId);
  } catch (err) {
    alert('Could not access camera/microphone. Please check permissions.');
    return;
  }

  // Join room
  socket.emit('join-room', { roomId, userName: name, userType: selectedUserType });

  // Preload AI model for non-verbal users
  if (selectedUserType === 'nonverbal') {
    loadAIModel();
  }
}

// ── Socket Events ──

function setupSocketListeners() {
  socket.on('existing-users', async (users) => {
    for (const user of users) {
      updateUserLabel(user.id, user.userName, user.userType);
      await WebRTCManager.createPeer(user.id, true);
    }
  });

  socket.on('user-joined', async ({ userId, userName, userType }) => {
    showNotification(`${userName} joined the call`);
    updateUserLabel(userId, userName, userType);
    await WebRTCManager.createPeer(userId, false);
  });

  socket.on('offer', async ({ from, offer }) => {
    await WebRTCManager.handleOffer(from, offer);
  });

  socket.on('answer', async ({ from, answer }) => {
    await WebRTCManager.handleAnswer(from, answer);
  });

  socket.on('ice-candidate', async ({ from, candidate }) => {
    await WebRTCManager.handleIceCandidate(from, candidate);
  });

  socket.on('user-left', ({ userId, userName }) => {
    WebRTCManager.removeRemoteVideo(userId);
    showNotification(`${userName} left the call`);
  });

  socket.on('chat-message', ({ from, userName, message, timestamp }) => {
    const isOwn = from === socket.id;
    addChatMessage(userName, message, isOwn, timestamp);
  });

  socket.on('sign-detected', ({ from, text, confidence, timestamp, sentence, words, category }) => {
    const labelEl = document.getElementById(`label-${from}`);
    const userName = labelEl ? labelEl.textContent : 'Participant';
    addSignMessage(userName, text, confidence, timestamp, false, sentence || '', words || []);
    if (sentence) {
      showSentenceBig(userName + ' says: ' + sentence);
    }
  });
}

function updateUserLabel(userId, userName, userType) {
  setTimeout(() => {
    const labelEl = document.getElementById(`label-${userId}`);
    if (labelEl) {
      labelEl.textContent = userName;
    }
  }, 500);
}

// ── AI Sign Detection ──

async function loadAIModel() {
  showNotification('Loading sign language AI model...');
  modelLoaded = await SignDetection.loadModel();
  if (modelLoaded) showNotification('AI model ready ✓');
}

function toggleAI() {
  if (!modelLoaded) {
    showNotification('AI model not loaded yet. Please wait...');
    if (selectedUserType !== 'nonverbal') {
      showNotification('Sign detection is for non-verbal users.');
    }
    return;
  }

  const btn = document.getElementById('btn-ai');
  aiEnabled = !aiEnabled;
  btn.classList.toggle('active', aiEnabled);

  if (aiEnabled) {
    const videoEl = document.getElementById('local-video');
    SignDetection.start(videoEl, (result) => {
      // Broadcast to room
      socket.emit('sign-detected', {
        roomId: currentRoom,
        text: result.sign,
        confidence: result.confidence,
        sentence: result.sentence || '',
        words: result.words || [],
        category: result.category
      });
      // Show in signs log
      addSignMessage('You', result.sign, result.confidence, new Date().toISOString(), true, result.sentence || '', result.words || []);
      // Show sentence banner big
      if (result.sentence) {
        showSentenceBig('✨ ' + result.sentence);
      }
    });
    showNotification('Sign detection enabled');
  } else {
    SignDetection.stop();
    showNotification('Sign detection paused');
  }
}

// ── Controls ──

function toggleMic() {
  micEnabled = WebRTCManager.toggleMic();
  const btn = document.getElementById('btn-mic');
  const icon = btn.querySelector('i');
  btn.classList.toggle('muted', !micEnabled);
  icon.className = micEnabled ? 'bi bi-mic-fill' : 'bi bi-mic-mute-fill';
}

function toggleCam() {
  camEnabled = WebRTCManager.toggleCam();
  const btn = document.getElementById('btn-cam');
  const icon = btn.querySelector('i');
  btn.classList.toggle('muted', !camEnabled);
  icon.className = camEnabled ? 'bi bi-camera-video-fill' : 'bi bi-camera-video-off-fill';
}

async function toggleScreen() {
  const success = await WebRTCManager.shareScreen();
  if (!success) showNotification('Screen sharing failed or was cancelled.');
}

function endCall() {
  if (aiEnabled) SignDetection.stop();
  WebRTCManager.closeAll();
  if (socket) socket.disconnect();

  document.getElementById('call-screen').classList.remove('active');
  document.getElementById('lobby-screen').classList.add('active');

  // Reset
  document.getElementById('video-grid').innerHTML = `
    <div class="video-container" id="local-container">
      <video id="local-video" autoplay muted playsinline></video>
      <div class="video-label">
        <i class="bi bi-person-fill me-1"></i>
        <span id="local-label">You</span>
        <span id="local-type-badge" class="badge ms-2"></span>
      </div>
      <div class="sign-overlay" id="local-sign-overlay"></div>
    </div>`;
  document.getElementById('chat-messages').innerHTML = '';
  document.getElementById('sign-messages').innerHTML = `
    <div class="text-center text-muted mt-4">
      <i class="bi bi-cpu fs-2 d-block mb-2"></i>
      Sign language detections will appear here
    </div>`;

  aiEnabled = false;
  document.getElementById('btn-ai').classList.remove('active');
}

function copyRoomId() {
  navigator.clipboard.writeText(currentRoom).then(() => {
    showNotification('Room ID copied to clipboard!');
  });
}

// ── Chat ──

function chatKeydown(e) {
  if (e.key === 'Enter') sendChat();
}

function sendChat() {
  const input = document.getElementById('chat-input');
  const msg = input.value.trim();
  if (!msg) return;
  socket.emit('chat-message', { roomId: currentRoom, message: msg, userName: currentUser.name });
  input.value = '';
}

function addChatMessage(userName, message, isOwn, timestamp) {
  const list = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = `message ${isOwn ? 'own' : ''}`;

  const time = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  div.innerHTML = `
    <div class="msg-name">${escapeHtml(userName)} · ${time}</div>
    <div class="msg-bubble">${escapeHtml(message)}</div>`;
  list.appendChild(div);
  // Smooth auto-scroll to latest message
  list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
}

// ── Signs Log ──

function addSignMessage(userName, sign, confidence, timestamp, isOwn = false, sentence = '', words = []) {
  // Only show if we have a real sentence
  if (!sentence) return;

  const list = document.getElementById('sign-messages');
  list.querySelector('.text-center')?.remove();

  const div = document.createElement('div');
  div.className = 'sign-message-clean';
  const time = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const nameStyle = isOwn ? 'color:#818cf8' : 'color:#34d399';
  div.innerHTML = `
    <span class="msg-name-clean" style="${nameStyle}">${escapeHtml(isOwn ? 'You' : userName)}</span>
    <span class="msg-sentence-clean">${escapeHtml(sentence)}</span>
    <span class="msg-time-clean">${time}</span>`;

  // Remove old anchor, add message, re-add anchor at bottom
  list.querySelector('.scroll-anchor')?.remove();
  list.appendChild(div);
  const anchor = document.createElement('div');
  anchor.className = 'scroll-anchor';
  list.appendChild(anchor);

  // Scroll to bottom
  requestAnimationFrame(() => {
    list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  });
}

function showSignBanner(text) {
  const banner = document.getElementById('sign-banner');
  const textEl = document.getElementById('sign-text');
  textEl.textContent = text;
  banner.classList.remove('d-none');
  clearTimeout(banner._timeout);
  banner._timeout = setTimeout(() => banner.classList.add('d-none'), 3000);
}

function showSentenceBig(sentence) {
  // Remove existing
  document.getElementById('sentence-popup')?.remove();

  const popup = document.createElement('div');
  popup.id = 'sentence-popup';
  popup.style.cssText = `
    position: fixed; top: 70px; left: 50%; transform: translateX(-50%);
    background: rgba(15,17,25,0.92);
    border: 1px solid rgba(79,110,247,0.45);
    color: #c7d2fe; padding: 8px 22px; border-radius: 30px;
    font-family: 'Sora', sans-serif; font-size: 0.88rem; font-weight: 500;
    z-index: 9999; backdrop-filter: blur(14px);
    box-shadow: 0 4px 20px rgba(79,110,247,0.25), inset 0 1px 0 rgba(255,255,255,0.05);
    max-width: 65vw; text-align: center; white-space: nowrap; overflow: hidden;
    text-overflow: ellipsis;
    animation: popIn 0.25s cubic-bezier(0.34,1.56,0.64,1);
  `;
  popup.textContent = sentence;
  document.body.appendChild(popup);

  // Auto remove after 5 seconds
  setTimeout(() => {
    popup.style.animation = 'fadeOut 0.3s ease forwards';
    setTimeout(() => popup.remove(), 300);
  }, 5000);
}

// ── Notifications ──

function showNotification(msg) {
  const el = document.createElement('div');
  el.style.cssText = `
    position: fixed; bottom: 90px; left: 50%; transform: translateX(-50%);
    background: rgba(30,33,48,0.95); border: 1px solid rgba(255,255,255,0.12);
    color: #e8eaf0; padding: 10px 20px; border-radius: 30px;
    font-size: 0.85rem; font-family: 'Sora', sans-serif;
    z-index: 9999; backdrop-filter: blur(10px);
    animation: fadeInUp 0.3s ease;
  `;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ── Utils ──
function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// CSS animations
const style = document.createElement('style');
style.textContent = `
  @keyframes fadeInUp {
    from { opacity: 0; transform: translateX(-50%) translateY(10px); }
    to { opacity: 1; transform: translateX(-50%) translateY(0); }
  }
  @keyframes popIn {
    from { opacity: 0; transform: translateX(-50%) scale(0.8); }
    to { opacity: 1; transform: translateX(-50%) scale(1); }
  }
  @keyframes fadeOut {
    from { opacity: 1; transform: translateX(-50%) scale(1); }
    to { opacity: 0; transform: translateX(-50%) scale(0.9); }
  }
  .sign-words-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
`;
document.head.appendChild(style);