import React, { useSyncExternalStore } from 'react';
import { MessageSquare, Radio } from 'lucide-react';
import { subtitleManagerSingleton } from '../../engine/audio/SubtitleManager';
import { tText } from '../../i18n/localization';
import { useHudTelemetry } from '../../store/useGameStore';

export const RadioSubtitleBanner: React.FC = () => {
  const hud = useHudTelemetry();
  const cue = useSyncExternalStore(
    subtitleManagerSingleton.subscribe,
    subtitleManagerSingleton.getSnapshot,
    subtitleManagerSingleton.getSnapshot
  );

  if (!cue) return null;

  const isTatmadaw = cue.faction === 'TATMADAW';
  const lang = hud.language;
  const speakerDisplay = tText(cue.speakerLabelEn, cue.speakerLabelMm, lang);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 z-30 flex justify-center px-3 sm:px-4 pointer-events-none select-none ${
        hud.isTouchActive ? 'top-20 sm:top-16' : 'bottom-12'
      }`}
    >
      <div
        className={`max-w-md w-full rounded-xs px-3 py-1.5 shadow-panel border backdrop-blur-md transition-all duration-200 ${
          cue.viaRadio
            ? 'bg-bg-primary/65 border-radio/75'
            : isTatmadaw
              ? 'bg-bg-primary/65 border-tatmadaw/75'
              : 'bg-bg-primary/65 border-eao/75'
        }`}
      >
        <div className="flex items-center justify-between gap-2 pb-0.5 mb-0.5 border-b border-surface-border font-mono text-[10px]">
          <span
            className={`inline-flex items-center gap-1 font-semibold font-myanmar ${
              cue.viaRadio ? 'text-radio' : isTatmadaw ? 'text-tatmadaw' : 'text-eao'
            }`}
          >
            {cue.viaRadio ? (
              <Radio className="w-3 h-3 animate-pulse" />
            ) : (
              <MessageSquare className="w-3 h-3" />
            )}
            <span>{speakerDisplay}</span>
          </span>

          {cue.viaRadio ? (
            <span className="inline-flex items-center gap-1.5 text-radio">
              <span>VHF {cue.radioFrequencyMhz}</span>
            </span>
          ) : (
            <span className="text-text-muted font-myanmar">
              {tText('COMMS', 'ဆက်သွယ်ချက်', lang)}
            </span>
          )}
        </div>

        {(lang === 'EN_MM' || lang === 'MM') && (
          <p className="font-myanmar text-xs sm:text-sm text-text-primary leading-snug">
            “{cue.textMyanmar}”
          </p>
        )}

        {(lang === 'EN_MM' || lang === 'EN') && cue.textEnglish && (
          <p
            className={`text-[11px] leading-snug ${
              lang === 'EN_MM'
                ? 'text-text-secondary mt-0.5 font-mono'
                : 'text-text-primary font-sans'
            }`}
          >
            “{cue.textEnglish}”
          </p>
        )}
      </div>
    </div>
  );
};
