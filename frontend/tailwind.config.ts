import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: {
          primary: 'rgb(var(--bg-primary-rgb) / <alpha-value>)',
          elevated: 'rgb(var(--bg-elevated-rgb) / <alpha-value>)',
        },
        surface: {
          DEFAULT: 'var(--surface)',
          strong: 'var(--surface-strong)',
          muted: 'var(--surface-muted)',
          border: 'var(--surface-border)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          hover: 'rgb(var(--accent-hover-rgb) / <alpha-value>)',
          muted: 'var(--accent-muted)',
          contrast: 'var(--accent-contrast)',
        },
        ally: {
          DEFAULT: 'rgb(var(--ally-rgb) / <alpha-value>)',
          muted: 'var(--ally-muted)',
        },
        hostile: {
          DEFAULT: 'rgb(var(--hostile-rgb) / <alpha-value>)',
          muted: 'var(--hostile-muted)',
        },
        success: {
          DEFAULT: 'rgb(var(--success-rgb) / <alpha-value>)',
          muted: 'var(--success-muted)',
        },
        warning: {
          DEFAULT: 'rgb(var(--warning-rgb) / <alpha-value>)',
        },
        tatmadaw: {
          DEFAULT: 'rgb(var(--faction-tatmadaw-rgb) / <alpha-value>)',
          muted: 'var(--faction-tatmadaw-muted)',
        },
        eao: {
          DEFAULT: 'rgb(var(--faction-eao-rgb) / <alpha-value>)',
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
          primary: 'rgb(var(--text-primary-rgb) / <alpha-value>)',
          secondary: 'rgb(var(--text-secondary-rgb) / <alpha-value>)',
          muted: 'rgb(var(--text-muted-rgb) / <alpha-value>)',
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
          DEFAULT: 'rgb(var(--radio-carrier-rgb) / <alpha-value>)',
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
