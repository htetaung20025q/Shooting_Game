import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { PlayerRepository } from '../db/repositories/PlayerRepository.js';
import { AuthenticationError, type AuthenticationService } from '../services/Authentication.js';
import { RoomAccessError, type RoomManager } from '../services/RoomManager.js';

const CreateRoomBodySchema = z.object({
  mode: z.enum(['DUEL_1V1', 'TEAM_5V5', 'ZOMBIE_COOP']),
  mapId: z.enum(['bago_east', 'border_battlefield', 'sector_zero', 'city_district', 'highland_village']).optional(),
  ruleset: z.enum(['ELIMINATION_BO5', 'SECTOR_CONTROL', 'DEATHMATCH']).optional(),
  matchDurationSec: z.number().int().min(120).max(1200).optional(),
  scoreLimit: z.number().int().min(3).max(150).optional(),
  preferredTeam: z.enum(['TATMADAW', 'EAO']).optional(),
  allySquadCount: z.number().int().min(0).max(24).optional(),
});

const JoinByCodeBodySchema = z.object({
  roomCode: z.string().min(4).max(20),
  preferredTeam: z.enum(['TATMADAW', 'EAO']).optional(),
});

export interface HttpAppDeps {
  readonly corsOrigins: readonly string[];
  readonly authService: AuthenticationService;
  readonly roomManager: RoomManager;
  readonly playerRepo: PlayerRepository;
  readonly logger: Logger;
  readonly isReady: () => boolean;
}

export function createHttpApp(deps: HttpAppDeps): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || deps.corsOrigins.includes(origin) || deps.corsOrigins.includes('*')) {
          cb(null, true);
          return;
        }
        cb(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type'],
    })
  );
  app.use(express.json({ limit: '32kb' }));

  const healthHandler = (_req: Request, res: Response): void => {
    if (!deps.isReady()) {
      res.status(503).json({ status: 'starting', service: 'vanguard-colyseus-server' });
      return;
    }
    res.status(200).json({
      status: 'ok',
      service: 'vanguard-colyseus-server',
      activeRooms: deps.roomManager.activeRoomCount,
    });
  };

  app.get('/health', healthHandler);
  app.get('/api/mp/health', healthHandler);

  app.post('/api/mp/rooms/create', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization ?? '';
      const player = await deps.authService.verifyAndResolvePlayer(authHeader);

      const parsed = CreateRoomBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ detail: 'Invalid private room configuration' });
        return;
      }

      const created = await deps.roomManager.createPrivateRoom(player, parsed.data.mode, {
        mapId: parsed.data.mapId,
        ruleset: parsed.data.ruleset,
        matchDurationSec: parsed.data.matchDurationSec,
        scoreLimit: parsed.data.scoreLimit,
        preferredTeam: parsed.data.preferredTeam,
        allySquadCount: parsed.data.allySquadCount,
      });

      res.status(201).json({
        dbRoomId: created.dbRoomId,
        colyseusRoomId: created.colyseusRoomId,
        roomCode: created.roomCode,
        mode: created.mode,
        maxPlayers: created.maxPlayers,
        config: created.config,
        roomEntryToken: created.roomEntryToken,
        reservation: created.reservation,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/mp/rooms/join-by-code', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization ?? '';
      const player = await deps.authService.verifyAndResolvePlayer(authHeader);

      const parsed = JoinByCodeBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ detail: 'Valid private room invitation code is required' });
        return;
      }

      const joined = await deps.roomManager.joinPrivateRoomByCode(
        player,
        parsed.data.roomCode,
        parsed.data.preferredTeam
      );

      res.status(200).json({
        dbRoomId: joined.dbRoomId,
        colyseusRoomId: joined.colyseusRoomId,
        mode: joined.mode,
        maxPlayers: joined.maxPlayers,
        roomEntryToken: joined.roomEntryToken,
        reservation: joined.reservation,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/mp/players/me/stats', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization ?? '';
      const player = await deps.authService.verifyAndResolvePlayer(authHeader);
      const [statistics, history, zombieProgress] = await Promise.all([
        deps.playerRepo.getStatistics(player.id),
        deps.playerRepo.getRecentMatchHistory(player.id, 15),
        deps.playerRepo.getZombieCityProgress(player.id),
      ]);
      res.status(200).json({ player, statistics, history, zombieProgress });
    } catch (err) {
      next(err);
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AuthenticationError) {
      res.status(err.statusCode).json({ detail: err.message });
      return;
    }
    if (err instanceof RoomAccessError) {
      res.status(err.statusCode).json({ detail: err.message });
      return;
    }
    deps.logger.error({ err }, 'Unhandled HTTP error in game-server');
    res.status(500).json({ detail: 'Internal multiplayer server error' });
  });

  return app;
}
