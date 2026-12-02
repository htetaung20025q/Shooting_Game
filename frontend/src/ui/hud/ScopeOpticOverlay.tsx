import React from 'react';
import type {
  HudTelemetrySnapshot,
  TargetLockHudState,
  WeaponId,
} from '../../contracts/game.contracts';

export interface ScopeOpticOverlayProps {
  readonly weaponId: WeaponId;
  readonly compassDeg: number;
  readonly stance: HudTelemetrySnapshot['stance'];
  readonly targetLock?: TargetLockHudState | null;
}

function cardinalLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  return dirs[Math.round(deg / 45) % 8];
}

export const ScopeOpticOverlay: React.FC<ScopeOpticOverlayProps> = ({
  weaponId,
  compassDeg,
  stance,
  targetLock,
}) => {
  const isMagnifiedScope =
    weaponId === 'awm_sniper' ||
    weaponId === 'svd_marksman' ||
    weaponId === 'rpg7_launcher' ||
    weaponId === 'carl_gustaf_at' ||
    weaponId === 'stinger_manpads';

  // 1. Holographic / Reflex / Tritium Sight Reticles for Close-to-Mid Range Weapons in ADS
  if (!isMagnifiedScope) {
    if (weaponId === 'm4a1_tactical' || weaponId === 'm249_saw' || weaponId === 'scar_h_battle') {
      // EOTech EXPS3 68-MOA Illuminated Holographic Speed-Ring + 1-MOA Center Dot
      return (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <svg
            viewBox="-60 -60 120 120"
            className="w-28 h-28 overflow-visible"
            style={{ filter: 'drop-shadow(0 0 4px var(--scope-reticle-glow))' }}
          >
            <circle
              cx="0"
              cy="0"
              r="26"
              fill="none"
              stroke="var(--scope-reticle-illum)"
              strokeWidth="1.4"
              strokeDasharray="34 7"
              opacity="0.92"
            />
            <line x1="0" y1="-33" x2="0" y2="-24" stroke="var(--scope-reticle-illum)" strokeWidth="1.5" />
            <line x1="0" y1="24" x2="0" y2="33" stroke="var(--scope-reticle-illum)" strokeWidth="1.5" />
            <line x1="-33" y1="0" x2="-24" y2="0" stroke="var(--scope-reticle-illum)" strokeWidth="1.5" />
            <line x1="24" y1="0" x2="33" y2="0" stroke="var(--scope-reticle-illum)" strokeWidth="1.5" />
            <circle cx="0" cy="0" r="1.6" fill="var(--scope-reticle-illum)" />
            <circle cx="0" cy="7" r="0.9" fill="var(--scope-reticle-illum)" opacity="0.7" />
          </svg>
        </div>
      );
    }

    if (weaponId === 'mp7_pdw' || weaponId === 'vector_kriss_smg') {
      // Aimpoint Micro T-2 Crisp 2-MOA Illuminated Red-Dot
      return (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <svg
            viewBox="-40 -40 80 80"
            className="w-20 h-20 overflow-visible"
            style={{ filter: 'drop-shadow(0 0 5px var(--scope-reticle-glow))' }}
          >
            <circle
              cx="0"
              cy="0"
              r="24"
              fill="none"
              stroke="var(--scope-bezel-highlight)"
              strokeWidth="1.2"
              opacity="0.35"
            />
            <circle cx="0" cy="0" r="2.2" fill="var(--scope-reticle-illum)" />
          </svg>
        </div>
      );
    }

    // Tritium Night-Sight Front Post Focus Dot for Iron-Sight Rifles, Shotguns, M79 & Sidearms
    return (
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
        <svg viewBox="-24 -24 48 48" className="w-12 h-12 overflow-visible">
          <circle
            cx="0"
            cy="0"
            r="1.6"
            fill="var(--scope-reticle-tritium)"
            opacity="0.9"
          />
        </svg>
      </div>
    );
  }

  // 2. Full-Screen Precision Magnified Optical Ballistic Scopes (AWM 8x Mil-Dot, SVD PSO-1 4x24, RPG-7 PGO-7 2.7x)
  const opticMeta =
    weaponId === 'awm_sniper'
      ? {
          model: 'PM II 8-24×56 FFP // MIL-DOT',
          mag: '8.0×',
          zero: '300M',
        }
      : weaponId === 'svd_marksman'
        ? {
            model: 'NPZ PSO-1M2 4×24 // STADIAMETRIC',
            mag: '4.0×',
            zero: '200M',
          }
        : weaponId === 'carl_gustaf_at'
          ? {
              model: 'M4 84MM TELESCOPIC // ANTI-CONVOY HEAT',
              mag: '3.0×',
              zero: '100-600M',
            }
          : weaponId === 'stinger_manpads'
            ? {
                model: 'FIM-92 IR/UV SEEKER // ANTI-HELICOPTER SAM',
                mag: '2.5×',
                zero: targetLock?.distanceMeters ? `RNG ${targetLock.distanceMeters}M` : '480M MAX',
              }
            : {
                model: 'PGO-7V 2.7× // HEAT ROCKET GRID',
                mag: '2.7×',
                zero: '100-500M',
              };

  return (
    <div className="fixed inset-0 flex items-center justify-center scope-ocular-backdrop pointer-events-none">
      {/* Outer Anodized Aluminum Ocular Tube Bezel & Multi-Coated Objective Glass */}
      <div className="relative w-[68vh] h-[68vh] rounded-full border-8 border-scope-bezel shadow-panel flex items-center justify-center overflow-hidden">
        {/* Multi-coated emerald/cyan objective lens reflection sheen */}
        <div className="absolute inset-0 rounded-full scope-lens-sheen" />
        {/* Inner precision machined retaining ring */}
        <div className="absolute inset-2 rounded-full border border-scope-bezel-hi pointer-events-none" />

        {/* Top & Bottom Internal Ocular Telemetry Readout */}
        <div className="absolute top-6 inset-x-0 flex items-center justify-center gap-6 font-mono text-2xs text-text-secondary/80 tracking-wider">
          <span>MAG {opticMeta.mag}</span>
          <span className="text-accent">
            HDG {String(compassDeg).padStart(3, '0')}° {cardinalLabel(compassDeg)}
          </span>
          <span>ZERO {opticMeta.zero}</span>
        </div>

        <div className="absolute bottom-6 inset-x-0 flex items-center justify-center gap-6 font-mono text-2xs text-text-muted tracking-wider">
          <span>{opticMeta.model}</span>
          <span className="text-ally">{stance === 'CROUCH' ? '● STABILIZED' : '○ STANDING'}</span>
        </div>

        {/* High-Precision Laser-Etched + Tritium Illuminated SVG Ballistic Reticle */}
        <svg viewBox="-200 -200 400 400" className="w-full h-full">
          <defs>
            <filter id="reticleRedGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="1.8" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {weaponId === 'awm_sniper' && (
            <g>
              {/* Outer Heavy Duplex Posts */}
              <line x1="-200" y1="0" x2="-92" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="3.2" />
              <line x1="92" y1="0" x2="200" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="3.2" />
              <line x1="0" y1="92" x2="0" y2="200" stroke="var(--scope-reticle-etch)" strokeWidth="3.2" />
              <line x1="0" y1="-200" x2="0" y2="-92" stroke="var(--scope-reticle-etch)" strokeWidth="2.0" />

              {/* Fine First-Focal-Plane Stadia Crosswires */}
              <line x1="-92" y1="0" x2="-8" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="0.9" />
              <line x1="8" y1="0" x2="92" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="0.9" />
              <line x1="0" y1="-92" x2="0" y2="-8" stroke="var(--scope-reticle-etch)" strokeWidth="0.9" />
              <line x1="0" y1="8" x2="0" y2="92" stroke="var(--scope-reticle-etch)" strokeWidth="0.9" />

              {/* Windage & Elevation Mil-Dots + Half-Mil Ticks */}
              {[16, 32, 48, 64, 80].map((pos, idx) => {
                const mil = idx + 1;
                return (
                  <g key={pos}>
                    {/* Horizontal Windage Mil-Dots & Half-Mil Ticks */}
                    <circle cx={-pos} cy={0} r={1.6} fill="var(--scope-reticle-etch)" />
                    <circle cx={pos} cy={0} r={1.6} fill="var(--scope-reticle-etch)" />
                    <line x1={-pos + 8} y1={-2.5} x2={-pos + 8} y2={2.5} stroke="var(--scope-reticle-etch)" strokeWidth="0.7" />
                    <line x1={pos - 8} y1={-2.5} x2={pos - 8} y2={2.5} stroke="var(--scope-reticle-etch)" strokeWidth="0.7" />

                    {/* Upper Elevation Ticks */}
                    <line x1={-3} y1={-pos} x2={3} y2={-pos} stroke="var(--scope-reticle-etch)" strokeWidth="0.8" />

                    {/* Lower Bullet-Drop Holdover Tree + Numbered MIL Sub-Tensions */}
                    <line
                      x1={-(4 + mil * 2.5)}
                      y1={pos}
                      x2={4 + mil * 2.5}
                      y2={pos}
                      stroke="var(--scope-reticle-etch)"
                      strokeWidth="0.95"
                    />
                    {mil % 2 === 0 && (
                      <text
                        x={9 + mil * 2.5}
                        y={pos + 3}
                        fill="var(--scope-reticle-etch)"
                        fontSize="7.5"
                        fontFamily="monospace"
                      >
                        {mil}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Illuminated Center Floating Cross & 0.25-MIL Dot */}
              <g filter="url(#reticleRedGlow)">
                <line x1="-6" y1="0" x2="-2" y2="0" stroke="var(--scope-reticle-illum)" strokeWidth="1.2" />
                <line x1="2" y1="0" x2="6" y2="0" stroke="var(--scope-reticle-illum)" strokeWidth="1.2" />
                <line x1="0" y1="-6" x2="0" y2="-2" stroke="var(--scope-reticle-illum)" strokeWidth="1.2" />
                <line x1="0" y1="2" x2="0" y2="6" stroke="var(--scope-reticle-illum)" strokeWidth="1.2" />
                <circle cx="0" cy="0" r="1.5" fill="var(--scope-reticle-illum)" />
              </g>
            </g>
          )}

          {weaponId === 'svd_marksman' && (
            <g>
              {/* PSO-1 Horizontal Thousandths Windage Scale */}
              <line x1="-185" y1="0" x2="-96" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="2.4" />
              <line x1="96" y1="0" x2="185" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="2.4" />
              <line x1="-96" y1="0" x2="-10" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="0.95" />
              <line x1="10" y1="0" x2="96" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="0.95" />

              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                const x = n * 9;
                const h = n % 5 === 0 ? 6.5 : 3.5;
                return (
                  <g key={n}>
                    <line x1={-x} y1={0} x2={-x} y2={h} stroke="var(--scope-reticle-etch)" strokeWidth="0.9" />
                    <line x1={x} y1={0} x2={x} y2={h} stroke="var(--scope-reticle-etch)" strokeWidth="0.9" />
                    {n === 10 && (
                      <>
                        <text x={-x - 5} y={15} fill="var(--scope-reticle-etch)" fontSize="7.5" fontFamily="monospace">
                          10
                        </text>
                        <text x={x - 4} y={15} fill="var(--scope-reticle-etch)" fontSize="7.5" fontFamily="monospace">
                          10
                        </text>
                      </>
                    )}
                  </g>
                );
              })}

              {/* Illuminated PSO-1 Primary Aiming Chevron + Ballistic Drop Chevrons */}
              <g filter="url(#reticleRedGlow)">
                <polyline
                  points="-8,9 0,0 8,9"
                  fill="none"
                  stroke="var(--scope-reticle-illum)"
                  strokeWidth="1.8"
                />
                {[26, 46, 68].map((cy) => (
                  <polyline
                    key={cy}
                    points={`-5,${cy + 6} 0,${cy} 5,${cy + 6}`}
                    fill="none"
                    stroke="var(--scope-reticle-illum)"
                    strokeWidth="1.3"
                    opacity="0.88"
                  />
                ))}
              </g>

              <line x1="0" y1="80" x2="0" y2="185" stroke="var(--scope-reticle-etch)" strokeWidth="1.4" />

              {/* Authentic PSO-1 1.7m Stadiametric Curved Rangefinder (Lower-Left Quadrant) */}
              <g transform="translate(-118, 96)">
                <line x1="0" y1="0" x2="76" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="1.1" />
                <path
                  d="M 4,-44 Q 26,-20 74,-5"
                  fill="none"
                  stroke="var(--scope-reticle-etch)"
                  strokeWidth="1.15"
                />
                <text x="-4" y="10" fill="var(--scope-reticle-etch)" fontSize="7" fontFamily="monospace">
                  1,7
                </text>
                {[
                  [8, '2'],
                  [24, '4'],
                  [42, '6'],
                  [58, '8'],
                  [72, '10'],
                ].map(([rx, lbl]) => (
                  <g key={String(lbl)}>
                    <line
                      x1={Number(rx)}
                      y1={-2}
                      x2={Number(rx)}
                      y2={3}
                      stroke="var(--scope-reticle-etch)"
                      strokeWidth="0.85"
                    />
                    <text
                      x={Number(rx) - 2.5}
                      y={10}
                      fill="var(--scope-reticle-etch)"
                      fontSize="6.8"
                      fontFamily="monospace"
                    >
                      {lbl}
                    </text>
                  </g>
                ))}
              </g>
            </g>
          )}

          {(weaponId === 'rpg7_launcher' || weaponId === 'carl_gustaf_at') && (
            <g>
              {/* PGO-7V 2.7x Optical Anti-Armor Rocket Drop Ladder (100m - 500m) */}
              <line x1="-150" y1="-28" x2="150" y2="-28" stroke="var(--scope-reticle-etch)" strokeWidth="0.9" />
              <line x1="0" y1="-62" x2="0" y2="128" stroke="var(--scope-reticle-etch)" strokeWidth="1.0" />
              {/* Bore zero "+" cross above */}
              <line x1="-8" y1="-48" x2="8" y2="-48" stroke="var(--scope-reticle-etch)" strokeWidth="1.1" />

              {/* Illuminated 200m Direct-Fire Aiming Cross */}
              <g filter="url(#reticleRedGlow)">
                <circle cx="0" cy="0" r="2.1" fill="var(--scope-reticle-illum)" />
                <line x1="-16" y1="0" x2="-4" y2="0" stroke="var(--scope-reticle-illum)" strokeWidth="1.5" />
                <line x1="4" y1="0" x2="16" y2="0" stroke="var(--scope-reticle-illum)" strokeWidth="1.5" />
              </g>

              {/* Range Ladder Lines: 200m, 300m, 400m, 500m with Moving-Vehicle Lead Ticks */}
              {[
                { y: 0, label: '2', span: 72 },
                { y: 30, label: '3', span: 62 },
                { y: 64, label: '4', span: 52 },
                { y: 102, label: '5', span: 42 },
              ].map(({ y, label, span }) => (
                <g key={label}>
                  <line
                    x1={-span}
                    y1={y}
                    x2={span}
                    y2={y}
                    stroke="var(--scope-reticle-etch)"
                    strokeWidth="1.05"
                  />
                  {[-3, -2, -1, 1, 2, 3].map((lead) => (
                    <line
                      key={lead}
                      x1={lead * (span / 3.5)}
                      y1={y - 3.5}
                      x2={lead * (span / 3.5)}
                      y2={y + 3.5}
                      stroke="var(--scope-reticle-etch)"
                      strokeWidth="0.9"
                    />
                  ))}
                  <text
                    x={-span - 11}
                    y={y + 3}
                    fill="var(--scope-reticle-etch)"
                    fontSize="8.5"
                    fontFamily="monospace"
                  >
                    {label}
                  </text>
                </g>
              ))}
            </g>
          )}

          {weaponId === 'stinger_manpads' && (
            <g>
              {/* FIM-92 Stinger IR/UV Target Seeker Optical Reticle */}
              <circle
                cx="0"
                cy="0"
                r="76"
                fill="none"
                stroke={
                  targetLock?.status === 'LOCKED'
                    ? 'var(--scope-reticle-illum)'
                    : targetLock?.status === 'ACQUIRING'
                      ? 'var(--warning)'
                      : 'var(--scope-reticle-tritium)'
                }
                strokeWidth={targetLock?.status === 'LOCKED' ? '2.0' : '1.4'}
                strokeDasharray={targetLock?.status === 'LOCKED' ? undefined : '10 6'}
                opacity="0.92"
              />
              {/* Inner IR Seeker Gate */}
              <rect
                x="-26"
                y="-26"
                width="52"
                height="52"
                fill="none"
                stroke={
                  targetLock?.status === 'LOCKED'
                    ? 'var(--scope-reticle-illum)'
                    : targetLock?.status === 'ACQUIRING'
                      ? 'var(--warning)'
                      : 'var(--scope-reticle-etch)'
                }
                strokeWidth="1.2"
                strokeDasharray="12 28"
              />
              {/* Stadiametric Horizon & Lead Ticks */}
              <line x1="-138" y1="0" x2="-34" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="1.1" />
              <line x1="34" y1="0" x2="138" y2="0" stroke="var(--scope-reticle-etch)" strokeWidth="1.1" />
              <line x1="0" y1="-138" x2="0" y2="-34" stroke="var(--scope-reticle-etch)" strokeWidth="1.1" />
              <line x1="0" y1="34" x2="0" y2="138" stroke="var(--scope-reticle-etch)" strokeWidth="1.1" />

              {/* Center Illuminated Seeker Dot */}
              <g filter="url(#reticleRedGlow)">
                <circle
                  cx="0"
                  cy="0"
                  r={targetLock?.status === 'LOCKED' ? '3.2' : '2.0'}
                  fill={
                    targetLock?.status === 'LOCKED'
                      ? 'var(--scope-reticle-illum)'
                      : targetLock?.status === 'ACQUIRING'
                        ? 'var(--warning)'
                        : 'var(--scope-reticle-tritium)'
                  }
                />
              </g>

              {/* In-Optic Lock Status & Progress Text */}
              <text
                x="0"
                y="102"
                textAnchor="middle"
                fill={
                  targetLock?.status === 'LOCKED'
                    ? 'var(--scope-reticle-illum)'
                    : targetLock?.status === 'ACQUIRING'
                      ? 'var(--warning)'
                      : 'var(--scope-reticle-tritium)'
                }
                fontSize="10"
                fontWeight="700"
                fontFamily="monospace"
              >
                {targetLock?.status === 'LOCKED'
                  ? `LOCKED // ${targetLock.targetName ?? 'AIRCRAFT'} (${targetLock.distanceMeters}M)`
                  : targetLock?.status === 'ACQUIRING'
                    ? `ACQUIRING LOCK ${targetLock.progressPct}% // ${targetLock.distanceMeters}M`
                    : 'IR SEEKER ACTIVE // AIM AT HELICOPTER'}
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};
