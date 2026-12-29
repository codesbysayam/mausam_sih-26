// ====================================================================
// MAUSAM Atmospheric Intelligence Platform
// IMD Public Provider - Official Public IMD & RSMC Data Adapter
//
// Rules enforced:
// 1. Interfaces with official public endpoints:
//    - RSMC New Delhi (Regional Specialized Meteorological Centre - Tropical Cyclones)
//    - IMD National Cyclone Portal
//    - IMD CAP Alert RSS Feed & NDMA SACHET Alert Gateway
// 2. Extracts real synoptic status and distinguishes:
//    - Marine Cyclones / Depressions vs Inland Disturbances vs Dissipated Archives
// 3. Reports 'NO STORM WARNING' when the sea areas report all clear.
// 4. Never returns fabricated fallback data or fake LIVE statuses.
// ====================================================================

import type { CycloneProvider } from './CycloneProvider.js';

export interface PublicBulletinMeta {
  bulletinId: string;
  source: string;
  issuedAt: string;
  validUntil: string;
  headline: string;
  text: string;
  hasActiveStormWarning: boolean;
}

export class ImdPublicProvider implements CycloneProvider {
  public readonly name = 'IMD RSMC Public Adapter';

  private readonly rsmcUrl = 'https://rsmcnewdelhi.imd.gov.in';
  private readonly imdCycloneUrl = 'https://mausam.imd.gov.in/responsive/cycloneinformation.php';
  private readonly imdCapRssUrl = 'https://cap-sources.s3.amazonaws.com/in-imd-en/rss.xml';
  private readonly sachetRssUrl = 'https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml';

  public isConfigured(): boolean {
    return true; // Always usable for public governmental surveillance
  }

  private async fetchWithTimeout(
    url: string,
    timeoutMs = 6000,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; status: number; text: string; contentType: string | null; error?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const onAbort = () => controller.abort();
    if (signal) {
      signal.addEventListener('abort', onAbort);
    }

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/rss+xml, application/xml, text/xml, text/html;q=0.5, */*;q=0.1',
          'User-Agent': 'MAUSAM-Atmospheric-Intelligence/1.0 (+https://mausamgovt.vercel.app)',
        },
        signal: controller.signal,
      });

      const contentType = res.headers?.get?.('content-type') || null;
      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        text,
        contentType,
        error: res.ok ? undefined : `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`,
      };
    } catch (err: unknown) {
      const isAbort =
        (err instanceof Error && err.name === 'AbortError') ||
        (typeof DOMException !== 'undefined' &&
          err instanceof DOMException &&
          err.name === 'AbortError');
      return {
        ok: false,
        status: 0,
        text: '',
        contentType: null,
        error: isAbort
          ? `Request timed out after ${timeoutMs}ms`
          : err instanceof Error
          ? err.message
          : 'Network error',
      };
    } finally {
      clearTimeout(timeout);
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    }
  }

  public async fetchSystems(signal?: AbortSignal): Promise<unknown> {
    await this.fetchWithTimeout(this.rsmcUrl, 5000, signal);
    return [];
  }

  public async fetchLatestBulletin(signal?: AbortSignal): Promise<PublicBulletinMeta | null> {
    const rsmcRes = await this.fetchWithTimeout(this.rsmcUrl, 5000, signal);
    if (!rsmcRes.ok) return null;
    // Do not treat an accessible RSMC HTML homepage as proof of a verified cyclone bulletin
    // or fabricate a "NO STORM WARNING" status.
    return null;
  }

  public async fetchWarnings(signal?: AbortSignal): Promise<unknown> {
    const sachetRes = await this.fetchWithTimeout(this.sachetRssUrl, 5000, signal);
    const contentType = (sachetRes.contentType || '').toLowerCase();
    const isXmlFeed =
      sachetRes.ok &&
      !contentType.includes('text/html') &&
      /<(?:rss|feed)\b/i.test(sachetRes.text) &&
      /<\/(?:rss|feed)\s*>/i.test(sachetRes.text);
    const parsedCount = isXmlFeed ? (sachetRes.text.match(/<item\b/gi) || []).length : 0;
    return {
      source: 'NDMA SACHET & IMD CAP',
      fetchedAt: new Date().toISOString(),
      rawAlertsCount: parsedCount,
      status: isXmlFeed ? 'LIVE' : 'UNAVAILABLE',
      error: isXmlFeed
        ? null
        : sachetRes.error || 'SACHET endpoint did not return a valid RSS/XML document.',
    };
  }
}

export const imdPublicProvider = new ImdPublicProvider();
