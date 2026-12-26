import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#05070D',
        surface: '#0D1119',
        raised: '#141A25',
        border: '#1E2735',
        primary: '#1E90FF',
        primaryBright: '#38B6FF',
        accent: '#00D1FF',
        danger: '#FF4D6A',
        success: '#2FE08C',
        warning: '#FFB648',
      },
    },
  },
  plugins: [],
};

export default config;
