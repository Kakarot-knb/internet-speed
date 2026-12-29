import type React from 'react';

export interface IconProps {
  size?: number;
  className?: string;
}

interface SvgShellProps extends IconProps {
  children: React.ReactNode;
}

function SvgIcon({ size = 20, className, children }: SvgShellProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

export function IconSignal({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M4 18v-3" />
      <path d="M9.3 18v-6" />
      <path d="M14.7 18V9" />
      <path d="M20 18V6" />
    </SvgIcon>
  );
}

export function IconOffline({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M4 18v-3" />
      <path d="M9.3 18v-4.5" />
      <path d="M14.7 18v-1" />
      <path d="M14.7 10.5V9" />
      <path d="M20 18v-2" />
      <path d="M20 11.5V6" />
      <path d="M4 4l16 16" />
    </SvgIcon>
  );
}

export function IconPlay({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M7.5 5.5l10.5 6.5-10.5 6.5z" />
    </SvgIcon>
  );
}

export function IconStop({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
    </SvgIcon>
  );
}

export function IconHistory({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5" />
      <path d="M3.5 4.5v4h4" />
      <path d="M12 7.5v4.8l3.2 1.9" />
    </SvgIcon>
  );
}

export function IconNetwork({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17" />
      <ellipse cx="12" cy="12" rx="3.75" ry="8.5" />
    </SvgIcon>
  );
}

export function IconChevronRight({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M9 6l6 6-6 6" />
    </SvgIcon>
  );
}

export function IconCopy({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </SvgIcon>
  );
}

export function IconCheck({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </SvgIcon>
  );
}

export function IconDownload({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M12 4.5v10.5" />
      <path d="M7.5 10.5L12 15l4.5-4.5" />
      <path d="M5 19h14" />
    </SvgIcon>
  );
}

export function IconUpload({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M12 15V4.5" />
      <path d="M7.5 9L12 4.5 16.5 9" />
      <path d="M5 19h14" />
    </SvgIcon>
  );
}

export function IconPause({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M8.5 5.5v13" />
      <path d="M15.5 5.5v13" />
    </SvgIcon>
  );
}

export function IconEye({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5-9.5-6.5-9.5-6.5z" />
      <circle cx="12" cy="12" r="2.75" />
    </SvgIcon>
  );
}

export function IconEyeOff({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M10.1 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.2 4" />
      <path d="M6.1 6.7C3.8 8.5 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.9-.4 4.1-1" />
      <path d="M10.2 10.2a2.75 2.75 0 0 0 3.6 3.6" />
      <path d="M4 4l16 16" />
    </SvgIcon>
  );
}

export function IconTrash({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M6.5 7l1 12a2 2 0 0 0 2 1.8h5a2 2 0 0 0 2-1.8l1-12" />
      <path d="M10.2 11.2v5.3" />
      <path d="M13.8 11.2v5.3" />
    </SvgIcon>
  );
}

export function IconUndo({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M4.5 9h9.5a5 5 0 0 1 0 10H12" />
      <path d="M8.5 5l-4 4 4 4" />
    </SvgIcon>
  );
}

export function IconClose({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </SvgIcon>
  );
}

export function IconRefresh({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9" />
      <path d="M19.5 4.5V9H15" />
    </SvgIcon>
  );
}

export function IconExport({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M12 4v10" />
      <path d="M8 8l4-4 4 4" />
      <path d="M5 13.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4.5" />
    </SvgIcon>
  );
}

export function IconCompare({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M4.5 7.5h11" />
      <path d="M12 4l3.5 3.5L12 11" />
      <path d="M19.5 16.5h-11" />
      <path d="M12 13l-3.5 3.5L12 20" />
    </SvgIcon>
  );
}

export function IconGauge({ size, className }: IconProps) {
  return (
    <SvgIcon size={size} className={className}>
      <path d="M5.2 16.8a7.8 7.8 0 1 1 13.6 0" />
      <path d="M12 13.8l4.1-4.3" />
      <circle cx="12" cy="14" r="1.2" />
    </SvgIcon>
  );
}
