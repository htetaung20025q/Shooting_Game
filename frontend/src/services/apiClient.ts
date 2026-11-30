import { z } from 'zod';
import {
  AuthResponseDtoSchema,
  CampaignProgressDtoSchema,
  MissionCompleteResponseDtoSchema,
  PlayerProfileDtoSchema,
  RoomSummaryDtoSchema,
  type AuthResponseDto,
  type CampaignProgressDto,
  type FactionId,
  type GameModeId,
  type MissionCompleteResponseDto,
  type MissionDifficulty,
  type MissionId,
  type PlayerProfileDto,
  type RoomSummaryDto,
  type WeaponId,
} from '../contracts/game.contracts';

const LeaderboardEntrySchema = z.object({
  rank: z.number().int(),
  callsign: z.string(),
  level: z.number().int(),
  mmr: z.number().int(),
  rank_tier: z.string(),
  kills: z.number().int(),
  deaths: z.number().int(),
  wins: z.number().int(),
});
export type LeaderboardEntryDto = z.infer<typeof LeaderboardEntrySchema>;

const WsTicketSchema = z.object({
  ticket: z.string(),
  expires_in: z.number().int(),
});

class ApiClientService {
  private accessToken: string | null = null;
  private csrfToken: string | null = null;

  public setSession(accessToken: string, csrfToken: string): void {
    this.accessToken = accessToken;
    this.csrfToken = csrfToken;
  }

  public clearSession(): void {
    this.accessToken = null;
    this.csrfToken = null;
  }

  public get isAuthenticated(): boolean {
    return this.accessToken !== null;
  }

  public getAccessToken(): string | null {
    return this.accessToken;
  }

  private makeIdempotencyKey(): string {
    return typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
    idempotentMutation = false
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Content-Type', 'application/json');
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    if (this.csrfToken) {
      headers.set('X-CSRF-Token', this.csrfToken);
    }
    if (idempotentMutation) {
      headers.set('Idempotency-Key', this.makeIdempotencyKey());
    }

    const apiBase = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
    const resp = await fetch(`${apiBase}/api/v1${path}`, {
      ...init,
      headers,
      credentials: apiBase ? 'include' : 'same-origin',
    });

    const json: unknown = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detail =
        typeof json === 'object' && json !== null && 'detail' in json
          ? String((json as { detail: unknown }).detail)
          : `Request failed (${resp.status})`;
      throw new Error(detail);
    }

    return schema.parse(json);
  }

  public async register(payload: {
    username: string;
    email: string;
    password: string;
    callsign: string;
  }): Promise<AuthResponseDto> {
    const res = await this.request('/auth/register', AuthResponseDtoSchema, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    this.setSession(res.access_token, res.csrf_token);
    return res;
  }

  public async login(payload: {
    username_or_email: string;
    password: string;
  }): Promise<AuthResponseDto> {
    const res = await this.request('/auth/login', AuthResponseDtoSchema, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    this.setSession(res.access_token, res.csrf_token);
    return res;
  }

  public async fetchMyProfile(): Promise<PlayerProfileDto> {
    return this.request('/profiles/me', PlayerProfileDtoSchema, { method: 'GET' });
  }

  public async unlockWeapon(weaponId: WeaponId): Promise<PlayerProfileDto> {
    return this.request(
      '/progression/unlock-weapon',
      PlayerProfileDtoSchema,
      {
        method: 'POST',
        body: JSON.stringify({ weapon_id: weaponId }),
      },
      true
    );
  }

  public async updateCustomization(visorColor: string, camoId: string): Promise<PlayerProfileDto> {
    return this.request('/profiles/me/customization', PlayerProfileDtoSchema, {
      method: 'PATCH',
      body: JSON.stringify({ visor_color: visorColor, camo_id: camoId }),
    });
  }

  public async fetchLeaderboards(): Promise<LeaderboardEntryDto[]> {
    return this.request('/leaderboards', z.array(LeaderboardEntrySchema), { method: 'GET' });
  }

  public async fetchRooms(): Promise<RoomSummaryDto[]> {
    return this.request('/matches/rooms', z.array(RoomSummaryDtoSchema), { method: 'GET' });
  }

  public async matchmakeOrJoin(
    mode: GameModeId,
    isRanked: boolean,
    preferredFaction: FactionId
  ): Promise<RoomSummaryDto> {
    return this.request(
      '/matches/matchmake',
      RoomSummaryDtoSchema,
      {
        method: 'POST',
        body: JSON.stringify({
          mode,
          is_ranked: isRanked,
          preferred_faction: preferredFaction,
        }),
      },
      true
    );
  }

  public async joinSpecificRoom(
    roomId: string,
    preferredFaction: FactionId
  ): Promise<RoomSummaryDto> {
    return this.request(
      `/matches/rooms/${encodeURIComponent(roomId)}/join`,
      RoomSummaryDtoSchema,
      {
        method: 'POST',
        body: JSON.stringify({ preferred_faction: preferredFaction }),
      },
      true
    );
  }

  public async issueWsTicket(): Promise<string> {
    const res = await this.request('/auth/ws-ticket', WsTicketSchema, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return res.ticket;
  }

  public async fetchCampaignProgress(): Promise<CampaignProgressDto> {
    return this.request('/missions/progress', CampaignProgressDtoSchema, {
      method: 'GET',
    });
  }

  public async completeMission(payload: {
    mission_id: MissionId;
    difficulty: MissionDifficulty;
    duration_sec: number;
    kills: number;
    headshots: number;
    optional_completed: boolean;
    squad_survived_ratio: number;
  }): Promise<MissionCompleteResponseDto> {
    return this.request(
      '/missions/complete',
      MissionCompleteResponseDtoSchema,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      true
    );
  }
}

export const apiClient = new ApiClientService();
