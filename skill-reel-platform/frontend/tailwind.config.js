/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        'ink-soft': 'rgb(var(--c-ink-soft) / <alpha-value>)',
        canvas: 'rgb(var(--c-canvas) / <alpha-value>)',
        coral: '#E8553F',
        linkedin: '#0A66C2',
        violet: '#4F46E5',
        mint: '#0F9E86',
        sun: '#D99A1E',
        cloud: 'rgb(var(--c-cloud) / <alpha-value>)',
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['"Inter"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 16px 40px -24px rgba(15, 23, 42, 0.25)',
        card: '0 1px 2px rgba(15, 23, 42, 0.05), 0 8px 24px -20px rgba(15, 23, 42, 0.25)',
        glow: '0 14px 34px -16px rgba(232, 85, 63, 0.45)',
        nav: '0 16px 40px -16px rgba(15, 23, 42, 0.35)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(0.9)', opacity: '0.7' },
          '80%, 100%': { transform: 'scale(1.7)', opacity: '0' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-8px)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.3s ease-out both',
        'pulse-ring': 'pulse-ring 1.8s cubic-bezier(0.2, 0.6, 0.4, 1) infinite',
        shimmer: 'shimmer 1.6s infinite',
        float: 'float 5s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
