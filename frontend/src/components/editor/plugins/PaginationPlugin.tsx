import { useEffect, useRef, useCallback } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useUIStore } from '../../../stores/useUIStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import {
  getEffectivePageConfig,
  getUsablePageHeight,
  getDeadZoneHeight,
} from '../../../core/layout/pageConfig';

/**
 * PaginationPlugin calculates and enforces page boundaries for Paginated mode.
 *
 * It measures root-level block elements (paragraphs, headings, lists, quotes, code blocks)
 * and applies calculated margin-top shifts to push overflowing blocks across the
 * page dead zone (bottom margin + desk gap + top margin) so they start cleanly
 * at the top writable margin of the next page.
 *
 * Key Architectural Guarantees:
 * 1. ZERO Lexical AST mutation: The underlying document tree and Markdown AST are
 *    completely untouched. No artificial page-break text or nodes contaminate saved files.
 * 2. Orphan Heading Protection: Prevents headings from being marooned alone at the
 *    bottom of a page without their following text.
 * 3. Dynamic Recalculation: Runs on editor updates, window resize, zoom, and font adjustments.
 * 4. Continuous Mode Cleanup: Strips all layout shifts when in continuous mode.
 */
export const PaginationPlugin = (): null => {
  const [editor] = useLexicalComposerContext();
  const layoutMode = useUIStore((s) => s.layoutMode);
  const pageSize = useUIStore((s) => s.pageSize);
  const zoomLevel = useUIStore((s) => s.zoomLevel);
  const layoutSettings = useSettingsStore((s) => s.layout);
  const rafIdRef = useRef<number | null>(null);

  const cleanLayoutShifts = useCallback((rootElement: HTMLElement) => {
    const children = Array.from(rootElement.children) as HTMLElement[];
    for (const child of children) {
      if (child.style.marginTop) {
        child.style.marginTop = '';
      }
      if (child.style.marginBottom) {
        child.style.marginBottom = '';
      }
      if (child.hasAttribute('data-page-break')) {
        child.removeAttribute('data-page-break');
      }
    }
  }, []);

  const recalculatePagination = useCallback(() => {
    const rootElement = editor.getRootElement();
    if (!rootElement) return;

    if (layoutMode === 'continuous') {
      cleanLayoutShifts(rootElement);
      useUIStore.getState().setPageCount(1);
      return;
    }

    const config = getEffectivePageConfig(pageSize, layoutSettings);
    const usableHeight = getUsablePageHeight(config);
    const deadZone = getDeadZoneHeight(config);

    const children = Array.from(rootElement.children) as HTMLElement[];
    if (children.length === 0) {
      useUIStore.getState().setPageCount(1);
      return;
    }

    let currentPage = 1;
    let currentHeightOnPage = 0;
    let prevMarginBottom = 0;

    // Minimum space required for a heading plus at least two lines of following content
    const HEADING_ORPHAN_THRESHOLD = layoutSettings.headingOrphanThresholdPx || 110;

    const advanceTallBlock = (blockTotalHeight: number) => {
      if (blockTotalHeight > usableHeight) {
        const pagesSpanned = Math.ceil(blockTotalHeight / usableHeight);
        currentPage += pagesSpanned - 1;
        currentHeightOnPage = blockTotalHeight % usableHeight || usableHeight;
      } else {
        currentHeightOnPage = blockTotalHeight;
      }
    };

    for (let i = 0; i < children.length; i++) {
      const child = children[i];

      // Reset previous shift first to measure natural block height
      child.style.marginTop = '';

      const rect = child.getBoundingClientRect();
      const naturalHeight = child.offsetHeight || Math.ceil(rect.height) || 28;
      const style = window.getComputedStyle(child);
      const marginBottom = parseFloat(style.marginBottom) || 0;
      const blockTotalHeight = naturalHeight + marginBottom;

      const isExplicitPageBreak =
        child.hasAttribute('data-lexical-page-break') ||
        Boolean(child.querySelector?.('[data-lexical-page-break="true"]'));

      if (isExplicitPageBreak) {
        const remainingOnPage = Math.max(0, usableHeight - currentHeightOnPage);
        child.style.marginBottom = `${remainingOnPage + deadZone}px`;
        child.setAttribute('data-page-break', 'true');
        currentPage += 1;
        currentHeightOnPage = 0;
        prevMarginBottom = 0;
        continue;
      }

      if (child.style.marginBottom) {
        child.style.marginBottom = '';
      }

      const isHeading = /^H[1-6]$/i.test(child.tagName);

      // Orphan Heading Protection:
      // If a heading has less than the threshold space left on the current page,
      // push it to the next page so it stays with its following paragraph.
      if (isHeading && currentHeightOnPage > 0) {
        const remainingOnPage = usableHeight - currentHeightOnPage;
        if (remainingOnPage < HEADING_ORPHAN_THRESHOLD) {
          // Compensate for adjacent vertical margin collapse between previous marginBottom and this marginTop
          const shift = Math.max(0, remainingOnPage) + deadZone + prevMarginBottom;
          child.style.marginTop = `${shift}px`;
          child.setAttribute('data-page-break', 'true');
          currentPage += 1;
          advanceTallBlock(blockTotalHeight);
          prevMarginBottom = marginBottom;
          continue;
        }
      }

      // Normal block overflow check:
      if (currentHeightOnPage > 0 && currentHeightOnPage + naturalHeight > usableHeight) {
        // Does not fit on current page -> push to top of next page
        const remainingOnPage = Math.max(0, usableHeight - currentHeightOnPage);
        const shift = remainingOnPage + deadZone + prevMarginBottom;
        child.style.marginTop = `${shift}px`;
        child.setAttribute('data-page-break', 'true');
        currentPage += 1;
        advanceTallBlock(blockTotalHeight);
      } else {
        // Fits on current page (or starts on empty page)
        child.style.marginTop = '';
        child.removeAttribute('data-page-break');

        if (blockTotalHeight > usableHeight && currentHeightOnPage === 0) {
          advanceTallBlock(blockTotalHeight);
        } else {
          currentHeightOnPage += blockTotalHeight;
        }
      }

      prevMarginBottom = marginBottom;
    }

    const totalPages = Math.max(1, currentPage);
    useUIStore.getState().setPageCount(totalPages);
  }, [editor, layoutMode, pageSize, layoutSettings, cleanLayoutShifts]);

  // Schedule recalculation using requestAnimationFrame to ensure layout measurements are stable
  const scheduleRecalculate = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = requestAnimationFrame(() => {
      recalculatePagination();
      rafIdRef.current = null;
    });
  }, [recalculatePagination]);

  useEffect(() => {
    // Initial calculation on mount or mode change
    scheduleRecalculate();

    // Recalculate on any editor update (typing, deleting, formatting, pasting)
    const unregisterUpdateListener = editor.registerUpdateListener(() => {
      scheduleRecalculate();
    });

    // Recalculate on window resize
    const handleResize = () => {
      scheduleRecalculate();
    };
    window.addEventListener('resize', handleResize);

    // ResizeObserver on the root element for dynamic font or container size changes
    const rootEl = editor.getRootElement();
    let resizeObserver: ResizeObserver | null = null;
    if (rootEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        scheduleRecalculate();
      });
      resizeObserver.observe(rootEl);
    }

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      unregisterUpdateListener();
      window.removeEventListener('resize', handleResize);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [editor, scheduleRecalculate, layoutMode, pageSize, zoomLevel, layoutSettings]);

  return null;
};
