/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    colors: {
      bg: 'var(--bg)', 'surface-1': 'var(--surface-1)', 'surface-2': 'var(--surface-2)', 'surface-3': 'var(--surface-3)',
      'border-subtle': 'var(--border-subtle)', 'border-strong': 'var(--border-strong)', brand: 'var(--brand)',
      'brand-charcoal': 'var(--yafra-charcoal)', 'brand-lime': 'var(--yafra-lime)', 'brand-green': 'var(--yafra-green)',
      'brand-blue': 'var(--yafra-blue)', 'brand-grey': 'var(--yafra-grey)', 'brand-mid-grey': 'var(--yafra-mid-grey)',
      'brand-lime-tint': 'var(--yafra-lime-tint)',
      'brand-hover': 'var(--brand-hover)', 'on-brand': 'var(--on-brand)',
      'on-brand-muted': 'var(--on-brand-muted)', 'on-brand-tint': 'var(--on-brand-tint)',
      'text-1': 'var(--text-1)',
      'text-2': 'var(--text-2)', 'text-3': 'var(--text-3)', selected: 'var(--selected)', danger: 'var(--danger)', warning: 'var(--warning)', transparent: 'transparent', current: 'currentColor',
    },
    extend: { fontFamily: { sans: ['Segoe UI', 'Inter', 'system-ui', 'sans-serif'] } },
  },
  plugins: [],
};
