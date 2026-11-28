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
    <div className="fixed bottom-32 inset-x-0 z-30 flex justify-center px-4 pointer-events-none select-none">
      <div
        className={`max-w-xl w-full rounded-sm px-4 py-2.5 shadow-panel border backdrop-blur-md transition-all duration-200 ${
          cue.viaRadio
            ? 'bg-subtitle-bg border-radio'
            : isTatmadaw
              ? 'bg-subtitle-bg border-tatmadaw'
              : 'bg-subtitle-bg border-eao'
        }`}
      >
        <div className="flex items-center justify-between gap-3 pb-1 mb-1 border-b border-surface-border font-mono text-2xs">
          <span
            className={`inline-flex items-center gap-1.5 font-semibold font-myanmar ${
              cue.viaRadio ? 'text-radio' : isTatmadaw ? 'text-tatmadaw' : 'text-eao'
            }`}
          >
            {cue.viaRadio ? (
              <Radio className="w-3.5 h-3.5 animate-pulse" />
            ) : (
              <MessageSquare className="w-3.5 h-3.5" />
            )}
            <span>{speakerDisplay}</span>
          </span>

          {cue.viaRadio ? (
            <span className="inline-flex items-center gap-2 text-radio">
              <span className="tracking-widest">▮▮▮▯</span>
              <span>VHF {cue.radioFrequencyMhz}</span>
            </span>
          ) : (
            <span className="text-text-muted font-myanmar">
              {tText('SQUAD COMMS', 'တပ်စိတ်ဆက်သွယ်ချက်', lang)}
            </span>
          )}
        </div>

        {(lang === 'EN_MM' || lang === 'MM') && (
          <p className="font-myanmar text-sm sm:text-base text-text-primary leading-relaxed tracking-wide">
            “{cue.textMyanmar}”
          </p>
        )}

        {(lang === 'EN_MM' || lang === 'EN') && cue.textEnglish && (
          <p
            className={`text-xs sm:text-sm leading-snug ${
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
