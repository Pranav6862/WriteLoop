/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          /* grading-room neutrals: a monitor surround is neutral, not blue */
          950: '#0B0C0E',
          900: '#141519',
          850: '#1B1D22',
          800: '#23262C',
          700: '#32363E',
          600: '#454B55',
        },
        grade: {
          /* accents lifted from the studio's own look presets, so colour
             teaches what the product can actually do */
          warm: '#E4A15B',   /* kodak 250 / golden hour */
          cool: '#6FD3E0',   /* tungsten / high-key */
          rose: '#E0798B',   /* neon night */
        },
        brand: {
          50: '#eef4ff',
          100: '#d9e6ff',
          200: '#bcd2ff',
          300: '#8eb4ff',
          400: '#598bff',
          500: '#3563ff',
          600: '#1f40f5',
          700: '#1a31e1',
          800: '#1c2cb6',
          900: '#1c2c8f',
        },
        neon: {
          violet: '#8b5cf6',
          cyan: '#22d3ee',
          lime: '#a3e635',
          amber: '#fbbf24',
        },
      },
      fontFamily: {
        display: ['Archivo', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      keyframes: {
        'rise': {
          '0%': { opacity: '0', transform: 'translateY(10px) scale(.985)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'scan': {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(400%)' },
        },
        'kenburns': {
          '0%': { transform: 'scale(1) translate3d(0,0,0)' },
          '50%': { transform: 'scale(1.08) translate3d(-1.5%, -1%, 0)' },
          '100%': { transform: 'scale(1) translate3d(0,0,0)' },
        },
        'shimmer': {
          '0%': { backgroundPosition: '200% 0' },
          '100%': { backgroundPosition: '-200% 0' },
        },
        'blink': {
          '0%,100%': { opacity: '1' },
          '50%': { opacity: '0.25' },
        },
      },
      animation: {
        rise: 'rise .24s cubic-bezier(.22,1,.36,1) both',
        scan: 'scan 3.2s linear infinite',
        kenburns: 'kenburns 12s ease-in-out infinite',
        shimmer: 'shimmer 2.4s linear infinite',
        blink: 'blink 1.4s ease-in-out infinite',
      },
      transitionTimingFunction: {
        soft: 'cubic-bezier(.22,1,.36,1)',   /* = --ease-out-soft  */
        expo: 'cubic-bezier(.16,1,.3,1)',    /* = --ease-out-expo  */
        inout: 'cubic-bezier(.65,0,.35,1)',  /* = --ease-in-out    */
      },
      transitionDuration: {
        // a bare `transition-*` used to land on Tailwind's 150ms, one off the
        // scale; the default is the fast token so nothing hand-writes a timing
        DEFAULT: '140ms',
        80: '80ms',
        140: '140ms',
        240: '240ms',
        380: '380ms',
        560: '560ms',
      },
      fontSize: {
        /* title-card display: wide, tight, deliberate */
        'display-xl': ['clamp(2.75rem, 7.2vw, 5.25rem)', { lineHeight: '.95', letterSpacing: '-.03em' }],
        'display-l': ['clamp(2rem, 4.4vw, 3.1rem)', { lineHeight: '1.02', letterSpacing: '-.025em' }],
        'display-m': ['clamp(1.4rem, 2.6vw, 2rem)', { lineHeight: '1.1', letterSpacing: '-.02em' }],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(139,92,246,.35), 0 20px 60px -20px rgba(53,99,255,.45)',
        monitor: 'inset 0 1px 0 rgba(255,255,255,.06), 0 40px 80px -40px rgba(0,0,0,.8)',
      },
    },
  },
  plugins: [],
}
