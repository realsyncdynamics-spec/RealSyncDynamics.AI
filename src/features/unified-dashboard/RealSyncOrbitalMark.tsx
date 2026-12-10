import {
  AppWindow,
  AudioLines,
  CalendarClock,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  MailCheck,
  Presentation,
  Receipt,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface RealSyncOrbitalMarkProps {
  size?: number;
  spinning?: boolean;
  className?: string;
}

export function RealSyncOrbitalMark({
  size = 32,
  spinning = false,
  className = '',
}: RealSyncOrbitalMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`rsu-orbital-mark ${spinning ? 'rsu-spin-slow' : ''} ${className}`}
      aria-hidden="true"
    >
      <ellipse
        cx="24"
        cy="24"
        rx="20"
        ry="8.2"
        transform="rotate(-31 24 24)"
        stroke="currentColor"
        strokeOpacity="0.9"
        strokeWidth="1.45"
      />
      <ellipse
        cx="24"
        cy="24"
        rx="15.5"
        ry="6.1"
        transform="rotate(-14 24 24)"
        stroke="currentColor"
        strokeOpacity="0.52"
        strokeWidth="1.1"
      />
      <ellipse
        cx="24"
        cy="24"
        rx="12.5"
        ry="5.2"
        transform="rotate(-52 24 24)"
        stroke="currentColor"
        strokeOpacity="0.34"
        strokeWidth="0.95"
      />
      <circle cx="38.2" cy="15.4" r="1.4" fill="currentColor" />
      <circle cx="10.8" cy="31.8" r="1.1" fill="currentColor" fillOpacity="0.75" />
      <circle cx="24" cy="24" r="4.6" fill="currentColor" fillOpacity="0.22" />
      <circle cx="24" cy="24" r="2.7" fill="currentColor" />
    </svg>
  );
}

export function CapabilityIcon({
  name,
  size = 14,
  className = '',
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  switch (name) {
    case 'LayoutTemplate':
      return <LayoutTemplate size={size} className={className} />;
    case 'Globe':
      return <Globe size={size} className={className} />;
    case 'AppWindow':
      return <AppWindow size={size} className={className} />;
    case 'Presentation':
      return <Presentation size={size} className={className} />;
    case 'Image':
      return <ImageIcon size={size} className={className} />;
    case 'Film':
      return <Film size={size} className={className} />;
    case 'FileText':
      return <FileText size={size} className={className} />;
    case 'Share2':
      return <Share2 size={size} className={className} />;
    case 'MailCheck':
      return <MailCheck size={size} className={className} />;
    case 'CalendarClock':
      return <CalendarClock size={size} className={className} />;
    case 'AudioLines':
      return <AudioLines size={size} className={className} />;
    case 'Receipt':
      return <Receipt size={size} className={className} />;
    case 'ShieldCheck':
      return <ShieldCheck size={size} className={className} />;
    case 'Layers':
      return <Layers size={size} className={className} />;
    default:
      return <Sparkles size={size} className={className} />;
  }
}
