import React, { useState } from 'react';
import { Copy, Check, RefreshCw, Shield, Wifi, X } from 'lucide-react';
import { AGENTS } from '../game/data';
import { generateRoomCode, sanitizeRoomCode } from '../game/net/p2pRoom';
import { LobbyPeer, LobbySnapshot } from '../game/net/types';
import { AgentId, Team } from '../game/types';

interface MultiplayerLobbyProps {
  lobby: LobbySnapshot;
  selectedAgent: AgentId;
  initialRoomCode: string;
  onJoinRoom: (roomCode: string, nickname: string, agentId: AgentId) => void;
  onLeaveRoom: () => void;
  onClose: () => void;
  onUpdateProfile: (updates: { name?: string; agentId?: AgentId; team?: Team; ready?: boolean }) => void;
  onToggleAutoDisconnect: (val: boolean) => void;
  onStartMatch: () => void;
}

const TRANSPORT_LABEL: Record<LobbyPeer['transport'], { text: string; cls: string }> = {
  p2p: { text: 'P2P', cls: 'text-[#38E4AE] border-[#38E4AE]/40' },
  relay: { text: 'RELAY', cls: 'text-[#F5B041] border-[#F5B041]/40' },
  connecting: { text: '연결중', cls: 'text-[#ECE8E1]/65 border-white/20' },
  disconnected: { text: '오프라인', cls: 'text-[#FF4655] border-[#FF4655]/40' },
};

export const MultiplayerLobby: React.FC<MultiplayerLobbyProps> = ({
  lobby,
  selectedAgent,
  initialRoomCode,
  onJoinRoom,
  onLeaveRoom,
  onClose,
  onUpdateProfile,
  onToggleAutoDisconnect,
  onStartMatch,
}) => {
  const [nickname, setNickname] = useState<string>(() => {
    try {
      return localStorage.getItem('valiance_nick') || 'Agent';
    } catch {
      return 'Agent';
    }
  });
  const [roomInput, setRoomInput] = useState<string>(() =>
    initialRoomCode ? sanitizeRoomCode(initialRoomCode) : generateRoomCode()
  );
  const [copied, setCopied] = useState<boolean>(false);

  const isInRoom = lobby.status === 'connected' || lobby.status === 'inMatch';
  const selfPeer = lobby.peers.find((p) => p.peerId === lobby.selfId);
  const teamA = lobby.peers.filter((p) => p.team === 'ally');
  const teamB = lobby.peers.filter((p) => p.team === 'enemy');
  const otherPeers = lobby.peers.filter((p) => p.peerId !== lobby.selfId);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim().slice(0, 16) || 'Agent';
    try {
      localStorage.setItem('valiance_nick', cleanName);
    } catch {
      // ignore storage failure
    }
    const cleanCode = sanitizeRoomCode(roomInput);
    setRoomInput(cleanCode);
    onJoinRoom(cleanCode, cleanName, selectedAgent);
  };

  const handleCopyInvite = async () => {
    const code = isInRoom ? lobby.roomCode : sanitizeRoomCode(roomInput);
    if (!code) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0F1923]/90 p-4">
      <div className="w-full max-w-3xl border border-white/15 bg-[#121D28] p-6 shadow-2xl tactical-clip">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-white/10 pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Wifi className="h-5 w-5 text-[#38E4AE]" />
              <h2 className="font-display text-2xl font-extrabold tracking-wider uppercase text-[#ECE8E1]">
                멀티플레이 · WebRTC P2P 로비
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#ECE8E1]/60">
              Cloudflare Workers Durable Object는 입장 시그널링만 처리하며, 교전·이동·스파이크 패킷은 브라우저 간 P2P로 직접 전송됩니다.
            </p>
          </div>
          <button
            onClick={() => {
              if (isInRoom) onLeaveRoom();
              onClose();
            }}
            className="border border-white/15 bg-white/5 p-1.5 text-[#ECE8E1]/75 hover:border-white/40 hover:text-white"
            aria-label="Close lobby"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Error Message */}
        {lobby.errorMessage && (
          <div className="mt-4 border border-[#FF4655]/50 bg-[#FF4655]/12 px-4 py-2.5 text-xs text-[#FFD7DA]">
            {lobby.errorMessage}
          </div>
        )}

        {/* Join / Create Room View */}
        {!isInRoom ? (
          <form onSubmit={handleJoin} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block font-display text-xs font-bold tracking-widest uppercase text-[#ECE8E1]/65">
                  닉네임 (최대 16자)
                </label>
                <input
                  type="text"
                  maxLength={16}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Agent"
                  className="w-full border border-white/15 bg-[#0F1923] px-3.5 py-2.5 text-sm text-[#ECE8E1] outline-none focus:border-[#38E4AE]"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-display text-xs font-bold tracking-widest uppercase text-[#ECE8E1]/65">
                  방 코드 (영문/숫자 4~12자리)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={12}
                    value={roomInput}
                    onChange={(e) => setRoomInput(sanitizeRoomCode(e.target.value))}
                    placeholder="VALI24"
                    className="font-mono-num w-full border border-white/15 bg-[#0F1923] px-3.5 py-2.5 text-sm uppercase tracking-widest text-[#ECE8E1] outline-none focus:border-[#38E4AE]"
                  />
                  <button
                    type="button"
                    onClick={() => setRoomInput(generateRoomCode())}
                    title="새 방 코드 생성"
                    className="border border-white/15 bg-white/5 px-3 text-[#ECE8E1] hover:border-[#38E4AE]"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <div className="flex items-center gap-2 text-[11px] text-[#ECE8E1]/60">
                <Shield className="h-3.5 w-3.5 text-[#38E4AE]" />
                <span>매치 중 시그널링 WS 종료 시 DO 요청 0건 유지</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="flex items-center gap-1.5 border border-white/15 bg-white/5 px-4 py-2.5 font-display text-xs font-bold tracking-wider uppercase text-[#ECE8E1] hover:border-white/40"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#38E4AE]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? '복사됨' : '초대 링크 복사'}
                </button>
                <button
                  type="submit"
                  disabled={lobby.status === 'connecting' || sanitizeRoomCode(roomInput).length < 4}
                  className="bg-[#FF4655] px-7 py-2.5 font-display text-sm font-extrabold tracking-widest uppercase text-[#ECE8E1] hover:bg-[#ff5a68] disabled:opacity-50 tactical-clip-sm"
                >
                  {lobby.status === 'connecting' ? '연결 중...' : '방 생성 · 참가'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          /* Connected Room Roster View */
          <div className="mt-5 space-y-4">
            {/* Room Info & Real DO Cost Telemetry */}
            <div className="flex flex-wrap items-center justify-between gap-3 border border-white/12 bg-[#0F1923] px-4 py-2.5">
              <div className="flex items-center gap-4">
                <div>
                  <div className="text-[10px] tracking-widest uppercase text-[#ECE8E1]/50">방 코드</div>
                  <div className="font-mono-num text-lg font-bold tracking-widest text-[#38E4AE]">
                    {lobby.roomCode}
                  </div>
                </div>
                <button
                  onClick={handleCopyInvite}
                  className="flex items-center gap-1.5 border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-bold text-[#ECE8E1] hover:border-[#38E4AE]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#38E4AE]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? '링크 복사됨' : '초대 링크'}
                </button>
              </div>

              <div className="flex items-center gap-5 font-mono-num text-[11px] text-[#ECE8E1]/75">
                <div>
                  <span className="text-[#ECE8E1]/45">DO REQ </span>
                  <span className="font-bold text-[#ECE8E1]">{lobby.doRequestsSent}</span>
                </div>
                <div>
                  <span className="text-[#ECE8E1]/45">P2P </span>
                  <span className="font-bold text-[#38E4AE]">
                    {otherPeers.filter((p) => p.transport === 'p2p').length}/{otherPeers.length}
                  </span>
                </div>
                <div>
                  <span className="text-[#ECE8E1]/45">WS </span>
                  <span className={lobby.signalingOpen ? 'font-bold text-[#F5B041]' : 'font-bold text-[#38E4AE]'}>
                    {lobby.signalingOpen ? '대기중' : '종료'}
                  </span>
                </div>
              </div>
            </div>

            {/* Two Team Columns */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {([
                { team: 'ally' as Team, title: 'A팀 · 공격 시작', color: 'text-[#38E4AE]', border: 'border-[#38E4AE]/30', list: teamA },
                { team: 'enemy' as Team, title: 'B팀 · 수비 시작', color: 'text-[#FF4655]', border: 'border-[#FF4655]/30', list: teamB },
              ]).map((col) => (
                <div key={col.team} className={`border ${col.border} bg-[#0F1923]/75 p-3`}>
                  <div className="mb-2 flex items-center justify-between">
                    <span className={`font-display text-sm font-bold tracking-wider uppercase ${col.color}`}>
                      {col.title} ({col.list.length}/4)
                    </span>
                    {selfPeer && selfPeer.team !== col.team && col.list.length < 4 && (
                      <button
                        onClick={() => onUpdateProfile({ team: col.team })}
                        className="border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold text-[#ECE8E1] hover:border-white/40"
                      >
                        팀 이동
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {col.list.length === 0 ? (
                      <div className="bg-white/4 px-3 py-2 text-xs text-[#ECE8E1]/40">비어 있음</div>
                    ) : (
                      col.list.map((p) => {
                        const isSelf = p.peerId === lobby.selfId;
                        const tr = TRANSPORT_LABEL[p.transport];
                        return (
                          <div
                            key={p.peerId}
                            className="flex items-center justify-between border border-white/8 bg-white/5 px-3 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5"
                                style={{ backgroundColor: AGENTS[p.agentId]?.color || '#38E4AE' }}
                              />
                              <span className={isSelf ? 'font-bold text-white' : 'text-[#ECE8E1]/85'}>
                                {p.name}
                                {isSelf ? ' (나)' : ''}
                              </span>
                              {p.isHost && (
                                <span className="border border-[#F5B041]/50 px-1 text-[9px] font-bold text-[#F5B041]">
                                  HOST
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] text-[#ECE8E1]/55">
                                {AGENTS[p.agentId]?.name}
                              </span>
                              {!isSelf && (
                                <span className={`border px-1 text-[9px] font-bold ${tr.cls}`}>
                                  {tr.text}
                                </span>
                              )}
                              <span
                                className={`text-[10px] font-bold ${
                                  p.ready || p.isHost ? 'text-[#38E4AE]' : 'text-[#ECE8E1]/40'
                                }`}
                              >
                                {p.isHost ? '방장' : p.ready ? '준비' : '대기'}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Agent Switcher + Host Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <div className="flex items-center gap-1.5">
                {(Object.keys(AGENTS) as AgentId[]).map((id) => {
                  const active = (selfPeer?.agentId || selectedAgent) === id;
                  return (
                    <button
                      key={id}
                      onClick={() => onUpdateProfile({ agentId: id })}
                      className={`border px-2.5 py-1.5 font-display text-xs font-bold tracking-wider uppercase ${
                        active
                          ? 'border-[#ECE8E1] bg-[#1D2E3F] text-white'
                          : 'border-white/12 bg-[#0F1923] text-[#ECE8E1]/65 hover:border-white/35'
                      }`}
                    >
                      {AGENTS[id].name}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {lobby.isHost ? (
                  <>
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#ECE8E1]/75">
                      <input
                        type="checkbox"
                        checked={lobby.autoDisconnectSignaling}
                        onChange={(e) => onToggleAutoDisconnect(e.target.checked)}
                        className="accent-[#38E4AE]"
                      />
                      <span>P2P 연결 후 WS 종료 (DO 절약)</span>
                    </label>
                    <button
                      onClick={onStartMatch}
                      className="bg-[#FF4655] px-6 py-2 font-display text-sm font-extrabold tracking-widest uppercase text-[#ECE8E1] hover:bg-[#ff5a68] tactical-clip-sm"
                    >
                      매치 시작
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => onUpdateProfile({ ready: !selfPeer?.ready })}
                    className={`border px-5 py-2 font-display text-sm font-extrabold tracking-widest uppercase tactical-clip-sm ${
                      selfPeer?.ready
                        ? 'border-[#38E4AE] bg-[#38E4AE] text-[#0F1923]'
                        : 'border-[#38E4AE] bg-transparent text-[#38E4AE] hover:bg-[#38E4AE]/15'
                    }`}
                  >
                    {selfPeer?.ready ? '준비 완료' : '준비하기'}
                  </button>
                )}

                <button
                  onClick={onLeaveRoom}
                  className="border border-white/15 bg-white/5 px-4 py-2 font-display text-xs font-bold tracking-wider uppercase text-[#ECE8E1]/75 hover:border-[#FF4655] hover:text-[#FF4655]"
                >
                  방 나가기
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
