/** Product Hunt's cat-less mark: the P in its orange circle (simple-icons' producthunt path) */
export const ProductHuntLogo = ({ size = 32 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="flex-shrink-0">
    <circle cx="12" cy="12" r="12" fill="#FF6154" />
    <path fill="#fff" d="M13.604 8.4h-3.405V12h3.405c.995 0 1.801-.806 1.801-1.801 0-.993-.805-1.799-1.801-1.799zm0 6h-3.405V18H7.801V6h5.804c2.319 0 4.2 1.88 4.2 4.199 0 2.321-1.881 4.201-4.201 4.201z" />
  </svg>
);
