import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import type { Logger } from 'pino';
import type { GameServerConfig } from '../config/serverConfig.js';
import type { DatabaseClient } from '../db/pool.js';
import { MatchRepository } from '../db/repositories/MatchRepository.js';
import { PlayerRepository } from '../db/repositories/PlayerRepository.js';
import { RoomRepository } from '../db/repositories/RoomRepository.js';
import { createHttpApp } from '../http/createHttpApp.js';
import { setRoomRuntimeServices } from '../rooms/BaseGameRoom.js';
import { DuelRoom } from '../rooms/DuelRoom.js';
import { TeamBattleRoom } from '../rooms/TeamBattleRoom.js';
import { ZombieCoopRoom } from '../rooms/ZombieCoopRoom.js';
import { AuthenticationService } from '../services/Authentication.js';
import { ReconnectionManager } from '../services/ReconnectionManager.js';
import { RoomCodeService } from '../services/RoomCodeService.js';
import { RoomManager } from '../services/RoomManager.js';

export interface BootstrappedGameServer {
  readonly config: GameServerConfig;
  readonly db: DatabaseClient;
  readonly httpServer: HttpServer;
  readonly gameServer: Server;
  readonly roomManager: RoomManager;
  readonly authService: AuthenticationService;
  readonly roomCodeService: RoomCodeService;
  readonly playerRepo: PlayerRepository;
  readonly roomRepo: RoomRepository;
  readonly matchRepo: MatchRepository;
  readonly logger: Logger;
  listen(): Promise<number>;
  shutdown(): Promise<void>;
}

export function bootstrapGameServer(deps: {
  readonly config: GameServerConfig;
  readonly db: DatabaseClient;
  readonly logger: Logger;
}): BootstrappedGameServer {
  let serverReady = false;

  const playerRepo = new PlayerRepository(deps.db);
  const roomRepo = new RoomRepository(deps.db);
  const matchRepo = new MatchRepository(deps.db);

  const authService = new AuthenticationService(deps.config.jwtSecretKey, playerRepo);
  const roomCodeService = new RoomCodeService(deps.config.roomCodeSecret);
  const reconnectionManager = new ReconnectionManager();

  const roomManager = new RoomManager(
    playerRepo,
    roomRepo,
    matchRepo,
    authService,
    roomCodeService,
    reconnectionManager,
    deps.logger,
    {
      tickRateHz: deps.config.tickRateHz,
      snapshotRateHz: deps.config.snapshotRateHz,
      reconnectGraceSec: deps.config.reconnectGraceSec,
    }
  );

  const expressApp = createHttpApp({
    corsOrigins: deps.config.corsOrigins,
    authService,
    roomManager,
    playerRepo,
    logger: deps.logger,
    isReady: () => serverReady,
  });

  const httpServer = createServer(expressApp);
  httpServer.on('connection', (socket) => {
    socket.setNoDelay(true);
  });
  const transport = new WebSocketTransport({
    server: httpServer,
    pingInterval: 5000,
    pingMaxRetries: 3,
    perMessageDeflate: false,
  });

  const gameServer = new Server({
    transport,
    greet: false,
    gracefullyShutdown: false,
  });

  gameServer.define('duel_1v1', DuelRoom);
  gameServer.define('team_5v5', TeamBattleRoom);
  gameServer.define('zombie_coop', ZombieCoopRoom);

  return {
    config: deps.config,
    db: deps.db,
    httpServer,
    gameServer,
    roomManager,
    authService,
    roomCodeService,
    playerRepo,
    roomRepo,
    matchRepo,
    logger: deps.logger,
    async listen(): Promise<number> {
      await gameServer.listen(deps.config.port, deps.config.host);
      serverReady = true;
      const addr = httpServer.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : deps.config.port;
      deps.logger.info(
        {
          port: boundPort,
          host: deps.config.host,
          tickRateHz: deps.config.tickRateHz,
          snapshotRateHz: deps.config.snapshotRateHz,
        },
        'Vanguard Colyseus Multiplayer Server listening'
      );
      return boundPort;
    },
    async shutdown(): Promise<void> {
      serverReady = false;
      deps.logger.info('Shutting down Vanguard Colyseus Multiplayer Server...');
      try {
        await gameServer.gracefullyShutdown(false);
      } catch (err) {
        deps.logger.warn({ err }, 'Colyseus graceful shutdown warning');
      }
      setRoomRuntimeServices(null);
      await deps.db.close();
      deps.logger.info('Multiplayer server shutdown complete');
    },
  };
}
