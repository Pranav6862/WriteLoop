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
          950: '#07070B',
          900: '#0B0B12',
          850: '#101019',
          800: '#161622',
          700: '#22222F',
          600: '#33334A',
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
        display: ['"Space Grotesk"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      keyframes: {
        'rise': {
          '0%': { opacity: '0', transform: 'translateY(14px)' },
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
        rise: 'rise .6s cubic-bezier(.22,1,.36,1) both',
        scan: 'scan 3.2s linear infinite',
        kenburns: 'kenburns 12s ease-in-out infinite',
        shimmer: 'shimmer 2.4s linear infinite',
        blink: 'blink 1.4s ease-in-out infinite',
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(139,92,246,.35), 0 20px 60px -20px rgba(53,99,255,.45)',
        monitor: 'inset 0 1px 0 rgba(255,255,255,.06), 0 40px 80px -40px rgba(0,0,0,.8)',
      },
    },
  },
  plugins: [],
}
