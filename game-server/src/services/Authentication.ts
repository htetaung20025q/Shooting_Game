import jwt, { type JwtPayload } from 'jsonwebtoken';
import { z } from 'zod';
import type { PlayerIdentityRecord } from '../../../shared/multiplayerTypes.js';
import type { PlayerRepository } from '../db/repositories/PlayerRepository.js';

const AccessClaimsSchema = z.object({
  sub: z.string().min(1),
  username: z.string().min(1).max(32).optional(),
  callsign: z.string().min(1).max(24).optional(),
});

const RoomEntryClaimsSchema = z.object({
  typ: z.literal('mp_room_entry'),
  playerId: z.string().uuid(),
  roomId: z.string().min(1),
  codeHash: z.string().length(64),
});

export type RoomEntryClaims = z.infer<typeof RoomEntryClaimsSchema>;

export class AuthenticationError extends Error {
  public constructor(message: string, public readonly statusCode: number = 401) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

export class AuthenticationService {
  public constructor(
    private readonly jwtSecret: string,
    private readonly playerRepo: PlayerRepository
  ) {}

  /**
   * Verifies bearer JWT compatible with FastAPI `/api/v1/auth/*` tokens and resolves/links
   * the persistent PostgreSQL `players` record without duplicating player identities.
   */
  public async verifyAndResolvePlayer(bearerToken: string): Promise<PlayerIdentityRecord> {
    const token = bearerToken.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      throw new AuthenticationError('Missing authentication token', 401);
    }

    let decoded: string | JwtPayload;
    try {
      decoded = jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw new AuthenticationError('Invalid or expired authentication token', 401);
    }

    const parsed = AccessClaimsSchema.safeParse(decoded);
    if (!parsed.success) {
      throw new AuthenticationError('Malformed authentication claims', 401);
    }

    const legacyUserId = parsed.data.sub;
    const username = (parsed.data.username ?? `op_${legacyUserId.slice(0, 8)}`).slice(0, 32);
    const callsign = (parsed.data.callsign ?? username.toUpperCase()).slice(0, 24);

    return this.playerRepo.upsertLinkedPlayer({
      legacyUserId,
      username,
      callsign,
    });
  }

  /**
   * Issues a short-lived signed room authorization token bound to one player + room + hashed room code.
   */
  public issueRoomEntryToken(playerId: string, roomId: string, codeHash: string): string {
    const payload: RoomEntryClaims = {
      typ: 'mp_room_entry',
      playerId,
      roomId,
      codeHash,
    };
    return jwt.sign(payload, this.jwtSecret, { algorithm: 'HS256', expiresIn: '60s' });
  }

  public verifyRoomEntryToken(token: string, expectedRoomId: string): RoomEntryClaims {
    let decoded: string | JwtPayload;
    try {
      decoded = jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw new AuthenticationError('Invalid or expired room authorization token', 403);
    }

    const parsed = RoomEntryClaimsSchema.safeParse(decoded);
    if (!parsed.success || parsed.data.roomId !== expectedRoomId) {
      throw new AuthenticationError('Unauthorized room access token', 403);
    }
    return parsed.data;
  }
}
