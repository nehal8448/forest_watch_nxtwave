/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        emerald: {
          950: '#06170e',
          900: '#0a2417',
          800: '#11442b',
        }
      }
    },
  },
  plugins: [],
}
