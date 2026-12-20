import React from 'react';
import {
  FileText,
  BarChart2,
  CloudRain,
  Sprout,
  Satellite,
  Radio,
  Wind,
  Sliders,
  ShieldCheck,
  Flame,
  Activity,
  Layers,
  BookOpen,
} from 'lucide-react';
import { MeteorologicalPublication } from '../../data/reportsAndArticles';

export interface CategoryTheme {
  label: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  accentColor: string;
  icon: React.ElementType;
  classification: 'OFFICIAL' | 'RESEARCH' | 'TECHNICAL';
}

export function getCategoryTheme(pub: MeteorologicalPublication): CategoryTheme {
  const cat = pub.category;
  const type = pub.type;

  if (cat === 'National Weather Observation' || type === 'PDF Bulletin') {
    return {
      label: 'Official Synoptic Bulletin',
      badgeBg: 'bg-[var(--m-accent-soft)]',
      badgeText: 'text-[var(--m-accent)]',
      badgeBorder: 'border-[var(--m-accent)]/30',
      accentColor: '#3B82F6',
      icon: CloudRain,
      classification: 'OFFICIAL',
    };
  }

  if (cat === 'Sub-Divisional Report') {
    return {
      label: 'Regional Telemetry',
      badgeBg: 'bg-[#3B82F6]/15',
      badgeText: 'text-[#60A5FA]',
      badgeBorder: 'border-[#60A5FA]/30',
      accentColor: '#60A5FA',
      icon: Radio,
      classification: 'OFFICIAL',
    };
  }

  if (cat === 'Agricultural Meteorology' || type === 'GKMS Bulletin') {
    return {
      label: 'Agrometeorological Advisory',
      badgeBg: 'bg-[#3B82F6]/15',
      badgeText: 'text-[#3B82F6]',
      badgeBorder: 'border-[#3B82F6]/30',
      accentColor: '#3B82F6',
      icon: Sprout,
      classification: 'OFFICIAL',
    };
  }

  if (cat === 'Environmental Registry') {
    return {
      label: 'Environmental Registry',
      badgeBg: 'bg-[#3B82F6]/15',
      badgeText: 'text-[#60A5FA]',
      badgeBorder: 'border-[#60A5FA]/30',
      accentColor: '#60A5FA',
      icon: Wind,
      classification: 'OFFICIAL',
    };
  }

  if (cat === 'Climatological Study') {
    return {
      label: 'Climatological Study',
      badgeBg: 'bg-[#F59E0B]/15',
      badgeText: 'text-[#FBBF24]',
      badgeBorder: 'border-[#FBBF24]/30',
      accentColor: '#FBBF24',
      icon: BarChart2,
      classification: 'RESEARCH',
    };
  }

  if (pub.id.includes('radar') || pub.keywords.some(k => k.toLowerCase().includes('radar'))) {
    return {
      label: 'Radar & Nowcasting',
      badgeBg: 'bg-[#8B5CF6]/15',
      badgeText: 'text-[#A78BFA]',
      badgeBorder: 'border-[#A78BFA]/30',
      accentColor: '#A78BFA',
      icon: Radio,
      classification: 'TECHNICAL',
    };
  }

  if (pub.id.includes('satellite') || pub.keywords.some(k => k.toLowerCase().includes('satellite') || k.toLowerCase().includes('isro'))) {
    return {
      label: 'Satellite Meteorology',
      badgeBg: 'bg-[#EC4899]/15',
      badgeText: 'text-[#F472B6]',
      badgeBorder: 'border-[#F472B6]/30',
      accentColor: '#F472B6',
      icon: Satellite,
      classification: 'TECHNICAL',
    };
  }

  if (cat === 'Scientific Monograph' || type === 'Research Article') {
    return {
      label: 'Scientific Monograph',
      badgeBg: 'bg-[#6366F1]/15',
      badgeText: 'text-[var(--m-accent)]',
      badgeBorder: 'border-[var(--m-accent)]/30',
      accentColor: '#3B82F6',
      icon: BookOpen,
      classification: 'RESEARCH',
    };
  }

  return {
    label: 'Technical Publication',
    badgeBg: 'bg-[#3B82F6]/15',
    badgeText: 'text-[#60A5FA]',
    badgeBorder: 'border-[#60A5FA]/30',
    accentColor: '#60A5FA',
    icon: FileText,
    classification: 'TECHNICAL',
  };
}

export function estimateReadingTime(pub: MeteorologicalPublication): string {
  const wordCount = (pub.abstract + ' ' + (pub.synopticSummary || '') + ' ' + pub.sections.map(s => s.content).join(' ')).split(/\s+/).length;
  const minutes = Math.max(3, Math.ceil(wordCount / 120));
  return `${minutes} min read`;
}
