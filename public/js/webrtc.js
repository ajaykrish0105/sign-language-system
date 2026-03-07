const WebRTCManager = (() => {
  const peers = {};
  let localStream = null;
  let socket = null;
  let currentRoomId = null;

  const ICE_SERVERS = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ]
  };

  function init(socketInstance, roomId) {
    socket = socketInstance;
    currentRoomId = roomId;
  }

  async function getLocalStream(videoEnabled = true, audioEnabled = true) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: videoEnabled ? { width: 1280, height: 720, facingMode: 'user' } : false,
        audio: audioEnabled
      });
      const localVideo = document.getElementById('local-video');
      if (localVideo) localVideo.srcObject = localStream;
      return localStream;
    } catch (err) {
      console.error('getUserMedia error:', err);
      throw err;
    }
  }

  async function createPeer(remoteUserId, isInitiator = true) {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    peers[remoteUserId] = pc;

    // Add local tracks
    if (localStream) {
      localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    }

    // Handle remote stream
    pc.ontrack = (event) => {
      addRemoteVideo(remoteUserId, event.streams[0]);
    };

    // ICE candidates
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('ice-candidate', { to: remoteUserId, candidate: event.candidate });
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log(`ICE state (${remoteUserId}):`, pc.iceConnectionState);
      if (pc.iceConnectionState === 'connected') {
        document.getElementById('connection-status').className = 'status-dot connected';
        document.getElementById('connection-status').innerHTML = '<i class="bi bi-circle-fill me-1"></i> Connected';
      }
    };

    if (isInitiator) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('offer', { to: remoteUserId, offer });
    }

    return pc;
  }

  async function handleOffer(from, offer) {
    const pc = await createPeer(from, false);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit('answer', { to: from, answer });
  }

  async function handleAnswer(from, answer) {
    const pc = peers[from];
    if (pc) await pc.setRemoteDescription(new RTCSessionDescription(answer));
  }

  async function handleIceCandidate(from, candidate) {
    const pc = peers[from];
    if (pc) await pc.addIceCandidate(new RTCIceCandidate(candidate));
  }

  function addRemoteVideo(userId, stream) {
    let container = document.getElementById(`video-${userId}`);
    if (!container) {
      container = document.createElement('div');
      container.className = 'video-container';
      container.id = `video-${userId}`;

      const video = document.createElement('video');
      video.autoplay = true;
      video.playsinline = true;
      video.srcObject = stream;

      const label = document.createElement('div');
      label.className = 'video-label';
      label.innerHTML = `<i class="bi bi-person-fill me-1"></i><span id="label-${userId}">Participant</span>`;

      container.appendChild(video);
      container.appendChild(label);
      document.getElementById('video-grid').appendChild(container);
    } else {
      container.querySelector('video').srcObject = stream;
    }
  }

  function removeRemoteVideo(userId) {
    const el = document.getElementById(`video-${userId}`);
    if (el) el.remove();
    if (peers[userId]) {
      peers[userId].close();
      delete peers[userId];
    }
  }

  function toggleMic() {
    if (!localStream) return false;
    const track = localStream.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      return track.enabled;
    }
    return false;
  }

  function toggleCam() {
    if (!localStream) return false;
    const track = localStream.getVideoTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      return track.enabled;
    }
    return false;
  }

  async function shareScreen() {
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];

      Object.values(peers).forEach(pc => {
        const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
        if (sender) sender.replaceTrack(screenTrack);
      });

      screenTrack.onended = () => {
        const camTrack = localStream.getVideoTracks()[0];
        Object.values(peers).forEach(pc => {
          const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
          if (sender && camTrack) sender.replaceTrack(camTrack);
        });
      };
      return true;
    } catch (err) {
      console.error('Screen share error:', err);
      return false;
    }
  }

  function closeAll() {
    Object.values(peers).forEach(pc => pc.close());
    Object.keys(peers).forEach(k => delete peers[k]);
    if (localStream) {
      localStream.getTracks().forEach(t => t.stop());
      localStream = null;
    }
  }

  return {
    init,
    getLocalStream,
    createPeer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    addRemoteVideo,
    removeRemoteVideo,
    toggleMic,
    toggleCam,
    shareScreen,
    closeAll,
    getPeers: () => peers
  };
})();