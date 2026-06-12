/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./options.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f9ff',
          100: '#e0f2fe',
          200: '#bae6fd',
          300: '#7dd3fc',
          400: '#38bdf8',
          500: '#0ea5e9',
          600: '#0284c7',
          700: '#0369a1',
          800: '#075985',
          900: '#0c4a6e',
        },
        dark: {
          50: '#f6f6f7',
          100: '#eef0f2',
          200: '#d7dbdf',
          300: '#b0b7bd',
          400: '#838e98',
          500: '#626f7c',
          600: '#4c5763',
          700: '#3f4752',
          800: '#272d34',
          950: '#0f1319',
        }
      },
    },
  },
  plugins: [],
}
