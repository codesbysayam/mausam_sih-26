// ====================================================================
// MAUSAM - ScrollStoryThread
// Inspired by portfolio ScrollStoryThread: subtle desktop-only
// editorial chapter navigation rail that observes meteorological
// sections, highlights the active chapter with a layoutId gold marker,
// and supports accessible keyboard/click smooth scrolling.
// ====================================================================

import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { MOTION_SPRING, useMausamMotion } from '../../motion';

export interface StoryChapter {
  id: string;
  label: string;
  index: string;
}

interface ScrollStoryThreadProps {
  chapters: StoryChapter[];
  className?: string;
}

export const ScrollStoryThread: React.FC<ScrollStoryThreadProps> = ({
  chapters,
  className = '',
}) => {
  const { reducedMotion } = useMausamMotion();
  const [activeId, setActiveId] = useState<string>(chapters[0]?.id || '');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    if (chapters.length === 0) return;

    const elements = chapters
      .map((c) => document.getElementById(c.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-22% 0px -55% 0px',
        threshold: [0, 0.25, 0.6],
      }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [chapters]);

  const handleJump = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    setActiveId(id);
    target.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  if (chapters.length < 2) return null;

  return (
    <nav
      aria-label="Observatory section progress"
      className={`hidden 2xl:flex fixed right-4 top-1/2 -translate-y-1/2 z-30 flex-col gap-1 py-2 px-1.5 rounded-xl bg-[var(--m-surface-1)]/85 backdrop-blur-md border border-[var(--m-border)] shadow-lg ${className}`}
    >
      {chapters.map((chapter) => {
        const isActive = activeId === chapter.id;
        return (
          <button
            key={chapter.id}
            type="button"
            onClick={() => handleJump(chapter.id)}
            aria-current={isActive ? 'location' : undefined}
            className={`relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[10.5px] font-mono transition-colors cursor-pointer text-left m-focus-ring ${
              isActive
                ? 'text-[var(--m-text-primary)] font-semibold'
                : 'text-[var(--m-text-muted)] hover:text-[var(--m-text-secondary)]'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="mausam-story-thread-active"
                transition={MOTION_SPRING.INDICATOR}
                aria-hidden="true"
                className="absolute inset-0 rounded-lg bg-[var(--m-surface-2)] border border-[var(--m-accent)]/35 -z-10"
              />
            )}
            <span className="text-[9.5px] text-[var(--m-accent)] tabular-nums">
              {chapter.index}
            </span>
            <span className="whitespace-nowrap">{chapter.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
