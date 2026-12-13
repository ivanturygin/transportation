/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#F5F7FA",
        surface: "#FFFFFF",
        line: "#E3E8EF",
        ink: "#1B2433",
        muted: "#667085",
        accent: {
          DEFAULT: "#4C6280",
          hover: "#3D516A"
        },
        income: "#1F8A5B",
        expense: "#C2413A",
        warning: "#B7791F",
        info: "#3E6B9E"
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif"
        ]
      }
    }
  },
  plugins: []
};
