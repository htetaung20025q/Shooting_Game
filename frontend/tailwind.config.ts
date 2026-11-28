import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: {
          primary: 'var(--bg-primary)',
          elevated: 'var(--bg-elevated)',
        },
        surface: {
          DEFAULT: 'var(--surface)',
          strong: 'var(--surface-strong)',
          muted: 'var(--surface-muted)',
          border: 'var(--surface-border)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          muted: 'var(--accent-muted)',
          contrast: 'var(--accent-contrast)',
        },
        ally: {
          DEFAULT: 'var(--ally)',
          muted: 'var(--ally-muted)',
        },
        hostile: {
          DEFAULT: 'var(--hostile)',
          muted: 'var(--hostile-muted)',
        },
        success: {
          DEFAULT: 'var(--success)',
          muted: 'var(--success-muted)',
        },
        warning: {
          DEFAULT: 'var(--warning)',
        },
        tatmadaw: {
          DEFAULT: 'var(--faction-tatmadaw)',
          muted: 'var(--faction-tatmadaw-muted)',
        },
        eao: {
          DEFAULT: 'var(--faction-eao)',
          muted: 'var(--faction-eao-muted)',
        },
        alert: {
          neutral: 'var(--alert-neutral)',
          'neutral-muted': 'var(--alert-neutral-muted)',
          suspicious: 'var(--alert-suspicious)',
          'suspicious-muted': 'var(--alert-suspicious-muted)',
          combat: 'var(--alert-combat)',
          'combat-muted': 'var(--alert-combat-muted)',
          searching: 'var(--alert-searching)',
          'searching-muted': 'var(--alert-searching-muted)',
        },
        text: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
        scope: {
          housing: 'var(--scope-housing)',
          bezel: 'var(--scope-bezel)',
          'bezel-hi': 'var(--scope-bezel-highlight)',
          etch: 'var(--scope-reticle-etch)',
          illum: 'var(--scope-reticle-illum)',
          tritium: 'var(--scope-reticle-tritium)',
        },
        radio: {
          DEFAULT: 'var(--radio-carrier)',
          muted: 'var(--radio-carrier-muted)',
        },
        subtitle: {
          bg: 'var(--subtitle-bg)',
        },
      },
      fontFamily: {
        display: ['var(--font-display)'],
        sans: ['var(--font-sans)'],
        mono: ['var(--font-mono)'],
        myanmar: ['var(--font-myanmar)'],
      },
      borderRadius: {
        xs: 'var(--radius-xs)',
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
      },
      spacing: {
        'hud-edge': 'var(--space-hud-edge)',
        'panel-pad': 'var(--space-panel-pad)',
        'gap-tight': 'var(--space-gap-tight)',
        'gap-std': 'var(--space-gap-std)',
      },
      fontSize: {
        '2xs': ['var(--text-2xs)', { lineHeight: '1.2' }],
        xs: ['var(--text-xs)', { lineHeight: '1.35' }],
        sm: ['var(--text-sm)', { lineHeight: '1.45' }],
        base: ['var(--text-base)', { lineHeight: '1.5' }],
        lg: ['var(--text-lg)', { lineHeight: '1.35' }],
        xl: ['var(--text-xl)', { lineHeight: '1.25' }],
        '2xl': ['var(--text-2xl)', { lineHeight: '1.15' }],
        '3xl': ['var(--text-3xl)', { lineHeight: '1.08' }],
        '4xl': ['var(--text-4xl)', { lineHeight: '1.02' }],
      },
      boxShadow: {
        panel: 'var(--shadow-panel)',
        glow: 'var(--shadow-glow)',
      },
    },
  },
  plugins: [],
};

export default config;
