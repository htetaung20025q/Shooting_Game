import React, { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { QUALITY_PROFILES } from '../../engine/core/QualityManager';

const CANVAS_GL_CONFIG = {
  antialias: gameEngineSingleton.settings.graphicsPreset !== 'LOW',
  powerPreference: 'high-performance' as const,
  stencil: false,
  depth: true,
};

const getGraphicsPreset = () => gameEngineSingleton.settings.graphicsPreset;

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
    if (!gameEngineSingleton.hasSceneInitStarted && camera instanceof THREE.PerspectiveCamera) {
      void gameEngineSingleton.initializeScene(scene, camera, gl);
    }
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
  const graphicsPreset = useSyncExternalStore(
    gameEngineSingleton.subscribe,
    getGraphicsPreset,
    getGraphicsPreset
  );
  const profile = QUALITY_PROFILES[graphicsPreset];
  const isTouch = gameEngineSingleton.isTouchActive;
  const maxDpr = isTouch ? Math.min(profile.dprMax, 1.45) : profile.dprMax;
  const dpr = useMemo<number>(() => {
    const winDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.max(0.65, Math.min(winDpr, maxDpr) * profile.renderScale);
  }, [maxDpr, profile.renderScale]);
  const initialCamera = useMemo(
    () => ({ fov: gameEngineSingleton.settings.fov, near: 0.08, far: profile.cameraFarMeters }),
    []
  );

  return (
    <div className="fixed inset-0 z-0">
      <Canvas dpr={dpr} gl={CANVAS_GL_CONFIG} camera={initialCamera}>
        <EngineSceneBridge />
      </Canvas>
    </div>
  );
};
