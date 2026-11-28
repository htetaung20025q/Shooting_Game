import React, { useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { QUALITY_PROFILES } from '../../engine/core/QualityManager';
import { useHudTelemetry } from '../../store/useGameStore';

const EngineSceneBridge: React.FC = () => {
  const { scene, camera, gl } = useThree();

  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.near = 0.08;
      camera.far = 1200;
      camera.updateProjectionMatrix();
      void gameEngineSingleton.initializeScene(scene, camera, gl);
    }
  }, [scene, camera, gl]);

  // Priority 1 gives our HDR MSAA + Bloom + CAS PostProcessingPipeline full render control
  useFrame((_, delta) => {
    try {
      gameEngineSingleton.tickFrame(delta);
    } catch (err) {
      console.error('[EngineTickError]', err);
    }
    gameEngineSingleton.renderSceneFrame();
  }, 1);

  return null;
};

export const GameViewport: React.FC = () => {
  useHudTelemetry();
  const profile = QUALITY_PROFILES[gameEngineSingleton.settings.graphicsPreset];

  return (
    <div className="fixed inset-0 z-0">
      <Canvas
        dpr={[1, profile.dprMax]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          stencil: false,
          depth: true,
        }}
        camera={{ fov: gameEngineSingleton.settings.fov, near: 0.08, far: 1200 }}
      >
        <EngineSceneBridge />
      </Canvas>
    </div>
  );
};
