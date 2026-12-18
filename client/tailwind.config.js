/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Noto Sans Thai"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        hud: {
          bg: '#050b14',
          panel: '#0a1628',
          card: '#0e1f38',
          border: '#173861',
          cyan: '#00e5ff',
          blue: '#0ea5e9',
          green: '#00e676',
          amber: '#ff9800',
          red: '#ff3d57',
        },
      },
    },
  },
  plugins: [],
};
