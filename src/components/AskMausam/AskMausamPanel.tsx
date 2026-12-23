// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Master Ask MAUSAM Meteorological Assistant Panel
// Canonical Orchestrator Integration with Zero-Discrepancy UI
// ====================================================================

import React, { useState, useEffect, useRef } from 'react';
import { RotateCcw, X, Send, Loader2 } from 'lucide-react';
import {
  AskMausamContext,
  AskMausamMessage,
  LanguageCode,
} from '../../types/askMausam';
import { AskMausamOrchestrator } from '../../services/askMausam/askMausamOrchestrator';
import { conversationMemory } from '../../services/askMausam/conversationMemory';
import { routeIntent, getIntentLoadingMessage } from '../../services/askMausam/intentRouter';
import { INDIA_STATES_UTS } from '../../data/indiaRegions';
import { MessageBubble, type SwitchLocationTarget } from './MessageBubble';
import { motion } from 'motion/react';
import { MAUSAM_MOTION, MOTION_SPRING, useMausamMotion } from '../../motion';
import type { WeatherDataBundle } from '../../services/weatherService';
import {
  buildGroundedTelemetryReply,
  getCapabilityItems,
  getSuggestedInquiries,
  stripRawAsterisks,
  type AskMausamTelemetryContext,
} from '../../services/askMausamAssistant';

export type { SwitchLocationTarget };

interface AskMausamPanelProps {
  currentLocation?: {
    name: string;
    city?: string;
    state?: string;
    country?: string;
    district?: string;
    lat: number;
    lng: number;
  };
  telemetryContext?: AskMausamTelemetryContext;
  weatherBundle?: WeatherDataBundle;
  onClose?: () => void;
  onSelectLocation?: (location: SwitchLocationTarget) => void;
}

const isValidNum = (v: unknown): v is number =>
  typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v);

export const AskMausamPanel: React.FC<AskMausamPanelProps> = ({
  currentLocation,
  telemetryContext,
  weatherBundle,
  onClose,
  onSelectLocation,
}) => {
  const [messages, setMessages] = useState<AskMausamMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Checking atmospheric observations…');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>('English');
  const [activeTab, setActiveTab] = useState<'CHAT' | 'REGIONS' | 'ABOUT'>('CHAT');
  const { reducedMotion } = useMausamMotion();
  const shortLang: 'EN' | 'HI' = preferredLanguage === 'Hindi' ? 'HI' : 'EN';

  // Authoritative Canonical Context (drives Header, Context Strip, and Answer Cards)
  const [canonicalContext, setCanonicalContext] = useState<AskMausamContext | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeAbortController = useRef<AbortController | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  // Reset stale conversation memory and immediately sync canonical context when active location changes
  useEffect(() => {
    let isMounted = true;
    conversationMemory.clear();
    setMessages([]);
    setCanonicalContext(null);

    const placeLabel =
      telemetryContext?.locationName || currentLocation?.city || currentLocation?.name || 'Active Location';
    const hasFreshLiveTemp = isValidNum(telemetryContext?.tempC);

    async function init() {
      // If live weatherBundle already supplied current telemetry, skip redundant initial fetch
      if (hasFreshLiveTemp && telemetryContext) {
        return;
      }
      try {
        const result = await AskMausamOrchestrator.execute({
          query: `Current weather in ${placeLabel}`,
          selectedAppLocation: currentLocation,
          liveTelemetrySeed: telemetryContext ? { ...telemetryContext, language: shortLang } : undefined,
          preferredLanguage,
        });

        if (isMounted) {
          setCanonicalContext(result.context);
        }
      } catch (err) {
        console.error('Failed to pre-fetch Ask MAUSAM context:', err);
      }
    }

    init();

    return () => {
      isMounted = false;
      if (activeAbortController.current) {
        activeAbortController.current.abort();
      }
    };
    // Sync strictly on active location identity, not parent object references
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    telemetryContext?.locationName,
    telemetryContext?.regionLabel,
    currentLocation?.lat,
    currentLocation?.lng,
  ]);

  const handleSendMessage = async (queryText?: string) => {
    const textToSend = (queryText || inputText).trim();
    if (!textToSend || isLoading) return;

    if (activeAbortController.current) {
      activeAbortController.current.abort();
    }
    const controller = new AbortController();
    activeAbortController.current = controller;

    setInputText('');

    const userMsg: AskMausamMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: textToSend,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);

    const routing = routeIntent(textToSend);
    const isInstantKnowledge =
      routing.isGeneralKnowledge ||
      routing.intent === 'GENERAL_KNOWLEDGE' ||
      routing.intent === 'ABOUT_MAUSAM' ||
      routing.intent === 'HELP' ||
      routing.intent === 'GREETING' ||
      routing.requiredTools.length === 0;

    if (!isInstantKnowledge) {
      setLoadingMessage(getIntentLoadingMessage(routing.intent));
      setIsLoading(true);
    }

    try {
      const result = await AskMausamOrchestrator.execute({
        query: textToSend,
        selectedAppLocation: currentLocation,
        liveTelemetrySeed: resolvedTelemetry,
        preferredLanguage,
        signal: controller.signal,
      });

      setCanonicalContext(result.context);

      const rawAnswer = stripRawAsterisks(result.response.answer || '');
      const fallbackReply = buildGroundedTelemetryReply(textToSend, resolvedTelemetry);
      const finalAnswer = rawAnswer.length > 0 ? rawAnswer : fallbackReply;

      const assistantMsg: AskMausamMessage = {
        id: `assistant-${Date.now()}`,
        sender: 'assistant',
        text: finalAnswer,
        timestamp: Date.now(),
        structured: {
          ...result.response,
          answer: finalAnswer,
        },
        contextSnapshot: result.context,
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;

      const errorMsg: AskMausamMessage = {
        id: `err-${Date.now()}`,
        sender: 'assistant',
        text: buildGroundedTelemetryReply(textToSend, resolvedTelemetry),
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleClearChat = () => {
    setMessages([]);
  };

  const curWeather = canonicalContext?.currentWeather;
  const activeWarnings = canonicalContext?.warnings || [];
  const topWarning = activeWarnings[0];

  const resolvedTelemetry: AskMausamTelemetryContext = {
    locationName:
      telemetryContext?.locationName || currentLocation?.city || canonicalContext?.location?.name || 'Active Location',
    regionLabel:
      telemetryContext?.regionLabel || currentLocation?.state || canonicalContext?.location?.state || 'Global Observatory',
    country: telemetryContext?.country || currentLocation?.country,
    lat: telemetryContext?.lat ?? currentLocation?.lat ?? 20.2961,
    lon: telemetryContext?.lon ?? currentLocation?.lng ?? 85.8245,
    tempC:
      telemetryContext?.tempC !== undefined && telemetryContext.tempC !== null
        ? telemetryContext.tempC
        : isValidNum(curWeather?.temperatureC)
        ? curWeather!.temperatureC
        : null,
    feelsLikeC:
      telemetryContext?.feelsLikeC !== undefined && telemetryContext.feelsLikeC !== null
        ? telemetryContext.feelsLikeC
        : isValidNum(curWeather?.feelsLikeC)
        ? curWeather!.feelsLikeC
        : null,
    skyCondition:
      telemetryContext?.skyCondition && telemetryContext.skyCondition !== 'Monitoring'
        ? telemetryContext.skyCondition
        : curWeather?.condition || 'Monitoring',
    humidityPct:
      telemetryContext?.humidityPct !== undefined && telemetryContext.humidityPct !== null
        ? telemetryContext.humidityPct
        : isValidNum(curWeather?.humidity)
        ? curWeather!.humidity
        : null,
    windKmh:
      telemetryContext?.windKmh !== undefined && telemetryContext.windKmh !== null
        ? telemetryContext.windKmh
        : isValidNum(curWeather?.windSpeedKmh)
        ? curWeather!.windSpeedKmh
        : null,
    windDirection: telemetryContext?.windDirection || curWeather?.windDirection,
    pressureHpa:
      telemetryContext?.pressureHpa !== undefined && telemetryContext.pressureHpa !== null
        ? telemetryContext.pressureHpa
        : isValidNum(curWeather?.pressureHpa)
        ? curWeather!.pressureHpa
        : null,
    rainProbPct:
      telemetryContext?.rainProbPct !== undefined && telemetryContext.rainProbPct !== null
        ? telemetryContext.rainProbPct
        : isValidNum(curWeather?.precipitationProbability)
        ? curWeather!.precipitationProbability
        : null,
    uvIndex:
      telemetryContext?.uvIndex !== undefined && telemetryContext.uvIndex !== null
        ? telemetryContext.uvIndex
        : isValidNum(curWeather?.uvIndex)
        ? curWeather!.uvIndex
        : null,
    visibilityKm:
      telemetryContext?.visibilityKm !== undefined && telemetryContext.visibilityKm !== null
        ? telemetryContext.visibilityKm
        : isValidNum(curWeather?.visibilityKm)
        ? curWeather!.visibilityKm
        : null,
    aqi:
      telemetryContext?.aqi !== undefined && telemetryContext.aqi !== null
        ? telemetryContext.aqi
        : isValidNum(canonicalContext?.aqi?.index)
        ? canonicalContext!.aqi!.index!
        : null,
    aqiCategory: telemetryContext?.aqiCategory || canonicalContext?.aqi?.category || null,
    pm25:
      telemetryContext?.pm25 !== undefined && telemetryContext.pm25 !== null
        ? telemetryContext.pm25
        : isValidNum(canonicalContext?.aqi?.pm25)
        ? canonicalContext!.aqi!.pm25!
        : null,
    pm10:
      telemetryContext?.pm10 !== undefined && telemetryContext.pm10 !== null
        ? telemetryContext.pm10
        : isValidNum(canonicalContext?.aqi?.pm10)
        ? canonicalContext!.aqi!.pm10!
        : null,
    warningSummary:
      telemetryContext && telemetryContext.alertCount > 0
        ? telemetryContext.warningSummary
        : topWarning
        ? `${topWarning.severity.toUpperCase()} Alert`
        : 'None',
    alertCount:
      telemetryContext && telemetryContext.alertCount > 0
        ? telemetryContext.alertCount
        : activeWarnings.length,
    dataSource:
      telemetryContext?.dataSource ||
      weatherBundle?.provenance?.provider ||
      canonicalContext?.sources?.[0]?.provider ||
      'Open-Meteo Model Grid',
    observedAt: telemetryContext?.observedAt || curWeather?.observedAt || null,
    isLive: Boolean(telemetryContext?.isLive ?? weatherBundle?.isLive ?? isValidNum(curWeather?.temperatureC)),
    language: shortLang,
  };

  const hasTemp = isValidNum(resolvedTelemetry.tempC);
  const hasHumidity = isValidNum(resolvedTelemetry.humidityPct);
  const hasWind = isValidNum(resolvedTelemetry.windKmh);
  const hasAqi = isValidNum(resolvedTelemetry.aqi);
  const aqiCat = resolvedTelemetry.aqiCategory || canonicalContext?.aqi?.category;
  const capabilityItems = getCapabilityItems(
    resolvedTelemetry.locationName,
    resolvedTelemetry.regionLabel,
    shortLang
  );
  const suggestedInquiries = getSuggestedInquiries(resolvedTelemetry.locationName, shortLang);

  return (
    <div className="flex flex-col h-full bg-[var(--m-surface-inset)] text-[var(--m-text-secondary)] font-sans">
      {/* 1. MASTER METEOROLOGICAL HEADER */}
      <div className="p-3.5 sm:p-4 bg-[var(--m-surface-1)] border-b border-[var(--m-border)] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] flex items-center justify-center text-[var(--m-accent)] font-bold font-mono text-sm shrink-0">
              M
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="ask-mausam-title"
                  className="text-sm sm:text-base font-bold text-[var(--m-text-primary)] tracking-tight"
                >
                  Ask MAUSAM
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#2563EB]/18 text-[#93C5FD] border border-[#3B82F6]/35 truncate max-w-[200px]">
                  {resolvedTelemetry.locationName}
                </span>
              </div>
              <span className="text-[11px] text-[var(--m-text-muted)] block truncate">
                Atmospheric Intelligence · {resolvedTelemetry.regionLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value as LanguageCode)}
              aria-label="Select Assistant Language"
              className="h-9 bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-xs font-mono text-[var(--m-text-primary)] rounded-lg px-2.5 outline-none cursor-pointer focus:border-[var(--m-accent)] shrink-0"
            >
              <option value="English">EN</option>
              <option value="Hindi">HI</option>
              <option value="Odia">OD</option>
              <option value="Bengali">BN</option>
              <option value="Tamil">TA</option>
              <option value="Telugu">TE</option>
              <option value="Marathi">MR</option>
            </select>

            <button
              type="button"
              onClick={handleClearChat}
              title="Reset conversation"
              aria-label="Reset conversation"
              className="!w-9 !h-9 !min-w-[36px] !min-h-[36px] shrink-0 flex items-center justify-center rounded-lg bg-[var(--m-surface-inset)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors cursor-pointer m-focus-ring"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                title="Close panel"
                aria-label="Close panel"
                className="!w-9 !h-9 !min-w-[36px] !min-h-[36px] shrink-0 flex items-center justify-center rounded-lg bg-[var(--m-surface-inset)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] transition-colors cursor-pointer m-focus-ring"
              >
                <X className="w-4 h-4 shrink-0" />
              </button>
            )}
          </div>
        </div>

        {/* 2. AUTHORITATIVE SYNCED TELEMETRY STRIP */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 p-2.5 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[11px] tabular-nums">
          <div className="flex flex-col px-1 min-w-0">
            <span className="text-[10px] text-[var(--m-text-muted)] uppercase font-mono">Temp</span>
            <span className="font-bold text-[var(--m-text-primary)] font-mono text-xs truncate">
              {hasTemp ? `${resolvedTelemetry.tempC!.toFixed(1)}°C` : 'Unavailable'}
            </span>
          </div>

          <div className="flex flex-col px-1 min-w-0">
            <span className="text-[10px] text-[var(--m-text-muted)] uppercase font-mono">Sky</span>
            <span className="font-medium text-[#93C5FD] truncate text-xs">
              {resolvedTelemetry.skyCondition}
            </span>
          </div>

          <div className="flex flex-col px-1 min-w-0">
            <span className="text-[10px] text-[var(--m-text-muted)] uppercase font-mono">Humidity</span>
            <span className="font-medium font-mono text-[var(--m-text-primary)] text-xs truncate">
              {hasHumidity ? `${Math.round(resolvedTelemetry.humidityPct!)}%` : 'Unavailable'}
            </span>
          </div>

          <div className="flex flex-col px-1 min-w-0">
            <span className="text-[10px] text-[var(--m-text-muted)] uppercase font-mono">Wind</span>
            <span className="font-medium font-mono text-[var(--m-text-primary)] truncate text-xs">
              {hasWind ? `${Math.round(resolvedTelemetry.windKmh!)} km/h` : 'Unavailable'}
            </span>
          </div>

          <div className="flex flex-col px-1 min-w-0">
            <span className="text-[10px] text-[var(--m-text-muted)] uppercase font-mono">AQI</span>
            <span
              className="font-medium font-mono text-xs truncate"
              style={{
                color: hasAqi
                  ? resolvedTelemetry.aqi! > 200
                    ? '#FCA5A5'
                    : resolvedTelemetry.aqi! > 100
                    ? '#FCD34D'
                    : '#93C5FD'
                  : '#94A3B8',
              }}
            >
              {hasAqi ? `${Math.round(resolvedTelemetry.aqi!)}${aqiCat ? ` (${aqiCat})` : ''}` : 'Monitoring'}
            </span>
          </div>

          <div className="flex flex-col px-1 min-w-0">
            <span className="text-[10px] text-[var(--m-text-muted)] uppercase font-mono">Warning</span>
            {resolvedTelemetry.alertCount > 0 ? (
              <span className="font-bold text-[10px] font-mono uppercase text-[#FBBF24] truncate">
                {resolvedTelemetry.warningSummary}
              </span>
            ) : (
              <span className="font-medium text-[11px] font-mono text-[#60A5FA] truncate">
                None
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 px-1 text-[10px] font-mono text-[var(--m-text-muted)]">
          <span className="truncate">
            {resolvedTelemetry.lat.toFixed(3)}°, {resolvedTelemetry.lon.toFixed(3)}° · {resolvedTelemetry.dataSource}
          </span>
          <span
            className={`shrink-0 px-1.5 py-0.5 rounded border uppercase tracking-wider text-[9px] ${
              resolvedTelemetry.isLive
                ? 'bg-[#2563EB]/16 text-[#93C5FD] border-[#3B82F6]/35'
                : 'bg-[#F59E0B]/14 text-[#FCD34D] border-[#F59E0B]/35'
            }`}
          >
            {resolvedTelemetry.isLive ? 'Synced' : 'Syncing'}
          </span>
        </div>
      </div>

      {/* 3. NAVIGATION TABS */}
      <div className="flex items-center border-b border-[var(--m-border)] bg-[var(--m-surface-inset)] px-3 sm:px-4 text-xs font-mono font-medium overflow-x-auto scrollbar-none">
        {(
          [
            { id: 'CHAT', label: 'Assistant Chat' },
            { id: 'REGIONS', label: 'All 36 States & UTs' },
            { id: 'ABOUT', label: 'Grounding Truth' },
          ] as const
        ).map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative min-h-[44px] sm:min-h-[40px] py-2 px-3 transition-colors cursor-pointer shrink-0 ${
                isSelected
                  ? 'text-[var(--m-accent)] font-bold'
                  : 'text-[var(--m-text-muted)] hover:text-[var(--m-text-primary)]'
              }`}
            >
              {tab.label}
              {isSelected && (
                <motion.span
                  layoutId={reducedMotion ? undefined : 'ask-mausam-tab-underline'}
                  transition={MOTION_SPRING.INDICATOR}
                  aria-hidden="true"
                  className="absolute left-2 right-2 bottom-0 h-[2px] rounded-full bg-[var(--m-accent)]"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* 4. BODY CONTENT */}
      {activeTab === 'CHAT' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3">
            {/* Semantic Grounded Briefing Card (Zero Raw Markdown Asterisks) */}
            <div className="rounded-xl bg-[#0C1220]/90 border border-[#94A3B8]/16 p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F8FAFC] tracking-[-0.015em]">
                  {shortLang === 'HI'
                    ? `${resolvedTelemetry.locationName} Atmospheric Brief`
                    : `Live Brief · ${resolvedTelemetry.locationName}`}
                </h3>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#2563EB]/16 text-[#93C5FD] border border-[#3B82F6]/30">
                  {shortLang}
                </span>
              </div>
              <ul className="list-disc pl-4 space-y-1.5 text-xs sm:text-[13px] text-[#E2E8F0] leading-relaxed">
                {capabilityItems.map((item) => (
                  <li key={item.title}>
                    <span className="font-semibold text-[#F8FAFC]">{item.title}</span>{' '}
                    <span className="text-[#94A3B8]">({item.hint})</span>
                  </li>
                ))}
              </ul>

              <div className="pt-2 border-t border-[#94A3B8]/12">
                <div className="font-mono text-[10px] tracking-[0.08em] uppercase text-[#94A3B8] mb-2">
                  Suggested Inquiries
                </div>
                <div className="flex flex-wrap gap-2">
                  {suggestedInquiries.map((inquiry) => (
                    <button
                      key={inquiry}
                      type="button"
                      onClick={() => handleSendMessage(inquiry)}
                      className="text-left px-3 py-2 rounded-lg bg-[#060A14] hover:bg-[#131B2E] border border-[#94A3B8]/20 hover:border-[#3B82F6]/50 text-xs text-[#E2E8F0] cursor-pointer transition-colors m-focus-ring"
                    >
                      {inquiry}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {messages.map((msg) => (
              <motion.div
                key={msg.id}
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: reducedMotion ? 0 : MAUSAM_MOTION.duration.fast,
                  ease: MAUSAM_MOTION.ease.out,
                }}
              >
                <MessageBubble
                  message={msg}
                  onSelectPrompt={(p) => handleSendMessage(p)}
                  onSelectLocation={onSelectLocation}
                />
              </motion.div>
            ))}

            {isLoading && (
              <div className="flex items-center justify-between p-3 rounded-lg bg-[var(--m-surface-1)] border border-[var(--m-border)] text-xs text-[var(--m-text-secondary)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="w-4 h-4 text-[var(--m-accent)] animate-spin shrink-0" />
                  <span className="text-[var(--m-accent)] font-medium truncate">{loadingMessage}</span>
                  <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                    {[0, 1, 2].map((dot) => (
                      <motion.span
                        key={dot}
                        className="w-1 h-1 rounded-full bg-[var(--m-accent)]"
                        animate={reducedMotion ? { opacity: 0.7 } : { opacity: [0.25, 1, 0.25] }}
                        transition={
                          reducedMotion
                            ? undefined
                            : { duration: 1.1, repeat: Infinity, delay: dot * 0.2, ease: 'easeInOut' }
                        }
                      />
                    ))}
                  </span>
                </div>
                <span className="text-[10px] text-[var(--m-text-muted)] font-mono uppercase shrink-0 ml-2">
                  Querying Providers
                </span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input field */}
          <div className="p-3 sm:p-4 bg-[var(--m-surface-1)] border-t border-[var(--m-border)] flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about weather, rainfall, warnings, AQI, agriculture..."
                disabled={isLoading}
                className="flex-1 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-sm text-[var(--m-text-primary)] placeholder-[var(--m-text-muted)] focus:outline-none focus:border-[var(--m-accent)] transition-colors"
              />
              <button
                type="button"
                onClick={() => handleSendMessage()}
                disabled={!inputText.trim() || isLoading}
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg bg-[var(--m-accent)] hover:bg-[var(--m-accent-hover)] disabled:opacity-40 text-[var(--m-on-accent)] hover:text-[var(--m-on-accent)] text-xs font-mono font-bold transition-colors flex items-center gap-1.5 cursor-pointer m-focus-ring shrink-0"
              >
                <span>Send</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between text-[10px] text-[var(--m-text-muted)] px-0.5 font-mono">
              <span>Grounding: IMD, SACHET, CPCB &amp; Open-Meteo Telemetry</span>
              <span>Zero-Discrepancy Enforcement</span>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'REGIONS' && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[var(--m-text-primary)] mb-1">
              All 36 Indian States &amp; Union Territories
            </h3>
            <p className="text-xs text-[var(--m-text-muted)]">
              Select any state or union territory to query live meteorological observations.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {INDIA_STATES_UTS.map((reg) => (
              <button
                key={reg.id}
                type="button"
                onClick={() => {
                  setActiveTab('CHAT');
                  handleSendMessage(`What is the current weather in ${reg.name}?`);
                }}
                className="min-h-[44px] p-2.5 rounded-lg bg-[var(--m-surface-1)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] hover:border-[var(--m-accent)]/45 transition-colors text-left flex items-center justify-between cursor-pointer m-focus-ring"
              >
                <div>
                  <span className="font-semibold text-[var(--m-text-primary)] text-xs block">{reg.name}</span>
                  <span className="text-[10px] text-[var(--m-text-muted)]">
                    {reg.capital} · {reg.type === 'STATE' ? 'State' : 'Union Territory'}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--m-accent)] font-mono tabular-nums">
                  {reg.code}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'ABOUT' && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-xs text-[var(--m-text-secondary)] leading-relaxed">
          <div className="m-panel p-4 space-y-1.5">
            <h4 className="font-bold text-[var(--m-text-primary)] text-sm">
              Truthful Meteorological Grounding
            </h4>
            <p>
              Ask MAUSAM operates as a tool-grounded meteorological system. Answers are synthesized from active station feeds, SACHET CAP bulletins, and calibrated atmospheric model data.
            </p>
          </div>

          <div className="m-panel p-4 space-y-1.5">
            <h4 className="font-bold text-[var(--m-text-primary)] text-sm">Official IMD Data Connector</h4>
            <p>
              Direct IMD API access uses registered server credentials when provisioned. When direct IMD access is unconfigured, the system discloses the active provider and serves calibrated Open-Meteo telemetry.
            </p>
          </div>

          <div className="m-panel p-4 space-y-1.5">
            <h4 className="font-bold text-[var(--m-text-primary)] text-sm">Zero Data Discrepancy Protocol</h4>
            <p>
              The header, context strip, answer cards, and message bubbles share a single synchronized canonical context so readings remain consistent across the assistant session.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
