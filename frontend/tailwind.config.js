/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        /* The admin suite is 350-odd Tailwind gray-* classes, and default gray is
           cool: blue-tinted text on blue-tinted borders is what makes a Tailwind
           dashboard look stock. Same steps, same luminance, warm cast - so every
           text-gray-500 / border-gray-200 in the app follows the brass instead of
           fighting it. Contrast of the reading tones was kept, not guessed. */
        gray: {
          50: '#F8F7F5',
          100: '#F0EFEA',
          200: '#E3E1DA',
          300: '#CFCBC2',
          400: '#A29E95',
          500: '#726E67',   /* 4.73:1 on gray-50 */
          600: '#5C5952',   /* 7.3:1 */
          700: '#474440',   /* 9.8:1 */
          800: '#323130',
          900: '#232221',   /* 14.6:1 */
          950: '#151414',
        },
        ink: {
          /* grading-room neutrals, warmed: a dark suite lit by a tungsten key reads
             as graphite, not as a blue dev-tool theme */
          950: '#0D0C0A',
          900: '#171614',
          850: '#1D1C19',
          800: '#252320',
          700: '#33312D',
          600: '#48453F',
        },
        grade: {
          /* accents lifted from the studio's own look presets, so colour
             teaches what the product can actually do */
          warm: '#E4A15B',   /* kodak 250 / golden hour */
          cool: '#6FD3E0',   /* tungsten / high-key */
          rose: '#E0798B',   /* neon night */
        },
        /* Tungsten brass, lifted from the studio's own key-light colour. A saturated
           electric blue on near-black is the single most recognisable sign of a
           generated page - and so is its violet cousin, which is why the `neon`
           group is gone rather than re-hued: its four members were exactly the
           palette every AI landing page reaches for. States that need a signal now
           use the two things a set actually has: warm light, and the red tally lamp. */
        brand: {
          50: '#FBF4EA',
          100: '#F4E3CC',
          200: '#E7C79F',
          300: '#D8A86F',
          400: '#C4874A',
          500: '#9E6636',
          600: '#7F4F2B',
          700: '#6C4427',
          800: '#52341F',
          900: '#3B2616',
        },
        signal: {
          tally: '#E4574C',   /* recording, hot mic, anything that must not be missed */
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
        monitor: 'inset 0 1px 0 rgba(255,255,255,.06), 0 40px 80px -40px rgba(0,0,0,.8)',
      },
    },
  },
  plugins: [],
}
