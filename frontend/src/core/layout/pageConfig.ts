import type { PageLayoutSettings } from '../../stores/useSettingsStore';

export type PageSizeName = 'A4' | 'Letter';
export type LayoutMode = 'continuous' | 'paginated';

export interface PageFormatConfig {
  name: PageSizeName;
  label: string;
  width: number; // in CSS pixels at 96 DPI
  height: number; // in CSS pixels at 96 DPI
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  pageGap: number; // visual gap between pages on canvas in px
}

export const PAGE_CONFIGS: Record<PageSizeName, PageFormatConfig> = {
  A4: {
    name: 'A4',
    label: 'A4 (210 × 297 mm)',
    width: 794,
    height: 1123,
    marginTop: 72,
    marginBottom: 72,
    marginLeft: 72,
    marginRight: 72,
    pageGap: 24,
  },
  Letter: {
    name: 'Letter',
    label: 'Letter (8.5 × 11 in)',
    width: 816,
    height: 1056,
    marginTop: 72,
    marginBottom: 72,
    marginLeft: 72,
    marginRight: 72,
    pageGap: 24,
  },
};

export function getEffectivePageConfig(
  pageSize: PageSizeName,
  layout?: Partial<PageLayoutSettings> | null,
): PageFormatConfig {
  const base = PAGE_CONFIGS[pageSize] || PAGE_CONFIGS.A4;
  if (!layout) return base;
  return {
    ...base,
    marginTop: layout.marginTopPx ?? base.marginTop,
    marginBottom: layout.marginBottomPx ?? base.marginBottom,
    marginLeft: layout.marginLeftPx ?? base.marginLeft,
    marginRight: layout.marginRightPx ?? base.marginRight,
    pageGap: layout.pageGapPx ?? base.pageGap,
  };
}

/**
 * Returns the writable content height on a single physical page.
 */
export function getUsablePageHeight(config: PageFormatConfig): number {
  return config.height - (config.marginTop + config.marginBottom);
}

/**
 * Returns the writable content width on a single physical page.
 */
export function getUsablePageWidth(config: PageFormatConfig): number {
  return config.width - (config.marginLeft + config.marginRight);
}

/**
 * Returns the total height of the non-writable zone between two consecutive pages
 * (bottom margin of page N + page gap on desk canvas + top margin of page N+1).
 */
export function getDeadZoneHeight(config: PageFormatConfig): number {
  return config.marginBottom + config.pageGap + config.marginTop;
}
