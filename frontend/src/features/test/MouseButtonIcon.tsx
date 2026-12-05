export default function MouseButtonIcon({ button }: { button: 'left' | 'right' | 'middle' }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {button === 'left' && <path d="M12 3a7 7 0 0 0-7 7h7z" fill="currentColor" stroke="none" opacity=".25" />}
      {button === 'right' && <path d="M12 3a7 7 0 0 1 7 7h-7z" fill="currentColor" stroke="none" opacity=".25" />}
      <rect x="5" y="3" width="14" height="18" rx="7" />
      <path d="M12 3v7m-7 0h14" />
      {button === 'middle' && <path d="M12 6.5v5" strokeWidth="3" />}
    </svg>
  )
}
