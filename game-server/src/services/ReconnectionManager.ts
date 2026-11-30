export interface ActiveSessionRecord {
  readonly playerId: string;
  readonly roomId: string;
  readonly sessionId: string;
  readonly connectedAtMs: number;
  disconnected: boolean;
}

export class ReconnectionManager {
  private readonly sessionsByPlayer = new Map<string, ActiveSessionRecord>();
  private readonly disconnectedHold = new Map<string, number>();

  /**
   * Checks whether the player already holds an active non-disconnected session.
   * Prevents duplicate simultaneous sessions across or within private rooms.
   */
  public hasActiveSession(playerId: string, allowSameRoomId?: string): boolean {
    const existing = this.sessionsByPlayer.get(playerId);
    if (!existing) return false;
    if (existing.disconnected && allowSameRoomId && existing.roomId === allowSameRoomId) {
      return false;
    }
    return true;
  }

  public getSessionForPlayer(playerId: string): ActiveSessionRecord | null {
    return this.sessionsByPlayer.get(playerId) ?? null;
  }

  public registerActiveSession(playerId: string, roomId: string, sessionId: string): void {
    this.disconnectedHold.delete(playerId);
    this.sessionsByPlayer.set(playerId, {
      playerId,
      roomId,
      sessionId,
      connectedAtMs: Date.now(),
      disconnected: false,
    });
  }

  public markDisconnectedGrace(playerId: string, roomId: string, sessionId: string): void {
    const current = this.sessionsByPlayer.get(playerId);
    if (!current || current.roomId !== roomId || current.sessionId !== sessionId) return;
    current.disconnected = true;
    this.disconnectedHold.set(playerId, Date.now());
  }

  public markReconnected(playerId: string, roomId: string, sessionId: string): void {
    this.disconnectedHold.delete(playerId);
    this.sessionsByPlayer.set(playerId, {
      playerId,
      roomId,
      sessionId,
      connectedAtMs: Date.now(),
      disconnected: false,
    });
  }

  public releaseSession(playerId: string, roomId?: string, sessionId?: string): void {
    const existing = this.sessionsByPlayer.get(playerId);
    if (!existing) return;
    if (roomId && existing.roomId !== roomId) return;
    if (sessionId && existing.sessionId !== sessionId) return;
    this.sessionsByPlayer.delete(playerId);
    this.disconnectedHold.delete(playerId);
  }

  public get activePlayerCount(): number {
    return this.sessionsByPlayer.size;
  }
}
