'use client';

import React from 'react';
import { splitWithNormalizedHighlight } from '@/lib/diff-utils';

export function HighlightedText({
  rawText,
  excerpt,
}: {
  rawText: string;
  excerpt?: string | null;
}) {
  const segments = splitWithNormalizedHighlight(rawText, excerpt);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark key={idx} className="evidence-highlight">
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
}
