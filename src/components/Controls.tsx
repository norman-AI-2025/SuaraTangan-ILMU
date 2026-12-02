import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function IconButton({ icon: Icon, label, onClick, active = false, className = '', disabled = false }: { icon: LucideIcon; label: string; onClick?: () => void; active?: boolean; className?: string; disabled?: boolean }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={`icon-button ${active ? 'icon-button-active' : ''} ${className}`}><Icon size={17} strokeWidth={1.65} /></button>;
}

export function Pill({ children, onClick, active = false, dark = false, disabled = false }: { children: ReactNode; onClick?: () => void; active?: boolean; dark?: boolean; disabled?: boolean }) {
  return <button type="button" disabled={disabled} onClick={onClick} className={`pill ${active ? 'pill-active' : ''} ${dark ? 'pill-dark' : ''}`}>{children}</button>;
}

export function SectionHeader({ title }: { eyebrow?: string; title: string; detail?: string }) {
  return <div className="section-header"><h2>{title}</h2></div>;
}
