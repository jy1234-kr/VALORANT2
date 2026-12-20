/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { BuyMenu } from './components/BuyMenu';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import { PauseModal } from './components/PauseModal';
import { TacticalHUD } from './components/TacticalHUD';
import { TitleScreen } from './components/TitleScreen';
import { audio } from './game/audio';
import { ValianceEngine } from './game/engine';
import { P2PRoomClient, sanitizeRoomCode } from './game/net/p2pRoom';
import { LobbySnapshot } from './game/net/types';
import { AgentId, GameMode, HudSnapshot } from './game/types';

const INITIAL_LOBBY: LobbySnapshot = {
  status: 'idle',
  errorMessage: '',
  roomCode: '',
  selfId: '',
  isHost: false,
  signalingOpen: false,
  autoDisconnectSignaling: true,
  doRequestsSent: 0,
  p2pPacketsSent: 0,
  p2pPacketsReceived: 0,
  relayFallbackCount: 0,
  peers: [],
  fillBots: false,
};

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ValianceEngine | null>(null);
  const netRef = useRef<P2PRoomClient | null>(null);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<AgentId>('zephyr');
  const [selectedMode, setSelectedMode] = useState<GameMode>('tactical');
  const [sensitivity, setSensitivity] = useState<number>(0.0021);
  const [crosshairColor, setCrosshairColor] = useState<string>('#38E4AE');
  const [muted, setMuted] = useState<boolean>(false);

  const [lobbyOpen, setLobbyOpen] = useState<boolean>(false);
  const [inviteRoomCode, setInviteRoomCode] = useState<string>('');
  const [lobby, setLobby] = useState<LobbySnapshot>(INITIAL_LOBBY);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = sanitizeRoomCode(params.get('room') || '');
    if (roomParam.length >= 4) {
      setInviteRoomCode(roomParam);
      setLobbyOpen(true);
    }
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new ValianceEngine(host, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const net = new P2PRoomClient({
      onLobbyChange: (snap) => {
        setLobby(snap);
      },
      onMatchStart: (peers, hostId, config) => {
        setLobbyOpen(false);
        engine.startMultiplayerMatch(peers, hostId, config);
      },
      onStatePacket: (pkt) => {
        engine.handleNetState(pkt);
      },
      onEventPacket: (pkt) => {
        engine.handleNetEvent(pkt);
      },
      onPeerDisconnected: (peerId, newHostId) => {
        engine.handleNetPeerDisconnected(peerId, newHostId);
      },
    });
    netRef.current = net;
    engine.setNetClient(net);

    return () => {
      net.disconnect();
      netRef.current = null;
      engine.setNetClient(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStartMatch = useCallback(() => {
    netRef.current?.disconnect();
    engineRef.current?.startMatch(selectedAgent, selectedMode);
  }, [selectedAgent, selectedMode]);

  const handleMainMenu = useCallback(() => {
    netRef.current?.disconnect();
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audio.setMuted(next);
      return next;
    });
  }, []);

  const handleSensitivityChange = useCallback((val: number) => {
    setSensitivity(val);
    engineRef.current?.setSensitivity(val);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0F1923]">
      {/* Isolated WebGL Canvas Host */}
      <div ref={canvasHostRef} className="absolute inset-0 h-full w-full" />

      {/* Title Screen */}
      {(!hud || hud.screen === 'title') && (
        <TitleScreen
          selectedAgent={selectedAgent}
          selectedMode={selectedMode}
          disableShortcuts={lobbyOpen}
          onSelectAgent={setSelectedAgent}
          onSelectMode={setSelectedMode}
          onStart={handleStartMatch}
          onOpenMultiplayer={() => setLobbyOpen(true)}
        />
      )}

      {/* P2P Multiplayer Lobby Modal */}
      {lobbyOpen && (!hud || hud.screen === 'title') && (
        <MultiplayerLobby
          lobby={lobby}
          selectedAgent={selectedAgent}
          initialRoomCode={inviteRoomCode}
          onJoinRoom={(code, name, agentId) => {
            netRef.current?.connect(code, name, agentId);
          }}
          onLeaveRoom={() => {
            netRef.current?.disconnect();
          }}
          onClose={() => setLobbyOpen(false)}
          onUpdateProfile={(updates) => {
            netRef.current?.updateProfile(updates);
          }}
          onToggleAutoDisconnect={(val) => {
            netRef.current?.setAutoDisconnectSignaling(val);
          }}
          onStartMatch={() => {
            netRef.current?.startMatch();
          }}
        />
      )}

      {/* Active Playing HUD */}
      {hud && hud.screen === 'playing' && (
        <>
          <TacticalHUD
            hud={hud}
            crosshairColor={crosshairColor}
            muted={muted}
            onToggleMute={handleToggleMute}
            onOpenBuy={() => engineRef.current?.toggleBuyMenu(true)}
            onOpenPause={() => engineRef.current?.togglePause(true)}
            onLockPointer={() => engineRef.current?.requestPointerLockSafe()}
          />

          {hud.buyMenuOpen && (
            <BuyMenu
              hud={hud}
              onBuyWeapon={(id) => engineRef.current?.buyWeapon(id)}
              onBuyShield={(kind) => engineRef.current?.buyShield(kind)}
              onBuyAbility={(slot) => engineRef.current?.buyAbility(slot)}
              onClose={() => engineRef.current?.toggleBuyMenu(false)}
              onSkipBuy={() => engineRef.current?.skipBuyPhase()}
            />
          )}
        </>
      )}

      {/* Pause or Match End Modal */}
      {hud && (hud.screen === 'paused' || hud.screen === 'matchEnd') && (
        <PauseModal
          hud={hud}
          sensitivity={sensitivity}
          crosshairColor={crosshairColor}
          muted={muted}
          onSensitivityChange={handleSensitivityChange}
          onCrosshairColorChange={setCrosshairColor}
          onToggleMute={handleToggleMute}
          onResume={() => engineRef.current?.togglePause(false)}
          onPlayAgain={handleStartMatch}
          onMainMenu={handleMainMenu}
        />
      )}
    </main>
  );
}
